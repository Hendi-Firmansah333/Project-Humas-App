import 'dart:io';

import 'package:dio/dio.dart';
import 'package:path_provider/path_provider.dart';
import 'package:poli_humas/config/api_config.dart';
import 'package:poli_humas/services/local_storage.dart';
import 'package:poli_humas/services/session_diagnostics.dart';

enum ApiErrorType {
  unauthorized,
  forbidden,
  notFound,
  badRequest,
  serverError,
  networkError,
  unknown,
}

enum _RefreshOutcome { success, invalid, transient }

class ApiException implements Exception {
  const ApiException({
    required this.message,
    required this.type,
    this.statusCode,
  });

  final String message;
  final ApiErrorType type;
  final int? statusCode;

  @override
  String toString() => message;
}

class ApiClient {
  ApiClient._();

  static final ApiClient instance = ApiClient._();

  static const _tokenKey = 'auth_token';

  Dio? _dio;
  String? _token;
  Future<void> Function()? onUnauthorized;
  bool _isHandlingUnauthorized = false;
  Future<_RefreshOutcome>? _refreshInFlight;

  Future<void> init() async {
    await LocalStorage.init();
    _token = await LocalStorage.getString(_tokenKey);
    if (_token == null || _token!.isEmpty) {
      // SharedPreferences pernah gagal persist di sebagian perangkat Android;
      // salinan file menjadi sumber pemulihan sesi.
      try {
        final file = await _tokenFile();
        if (file.existsSync()) {
          final saved = file.readAsStringSync().trim();
          if (saved.isNotEmpty) {
            _token = saved;
            await LocalStorage.setString(_tokenKey, saved);
            await SessionDiagnostics.log('token restored from file');
          }
        }
      } catch (_) {}
    }
    _dio = Dio(
      BaseOptions(
        baseUrl: ApiConfig.baseUrl,
        connectTimeout: const Duration(seconds: 15),
        receiveTimeout: const Duration(seconds: 20),
        headers: {'Accept': 'application/json', 'Content-Type': 'application/json'},
      ),
    );
    _dio!.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) {
          if (ApiConfig.baseUrl.contains('ngrok')) {
            options.headers['ngrok-skip-browser-warning'] = '69420';
          }
          if (_token != null && _token!.isNotEmpty) {
            options.headers['Authorization'] = 'Bearer $_token';
          }
          handler.next(options);
        },
        onError: (DioException e, handler) async {
          final statusCode = e.response?.statusCode;
          String? serverMessage;

          if (e.response?.data is Map<String, dynamic>) {
            final data = e.response!.data as Map<String, dynamic>;
            if (data['message'] != null) {
              final msg = data['message'];
              serverMessage = msg is List ? msg.join(', ') : msg.toString();
            }
          }

          ApiErrorType errorType;
          String userFriendlyMessage;

          if (statusCode == 401) {
            errorType = ApiErrorType.unauthorized;
            userFriendlyMessage = serverMessage ?? 'Sesi Anda telah berakhir. Silakan masuk kembali.';
            final path = e.requestOptions.path;
            final isAuthEndpoint =
                path.contains('/auth/login') || path.contains('/auth/logout');
            final isRefreshEndpoint = path.contains('/auth/refresh');
            final alreadyRetried = e.requestOptions.extra['_retried401'] == true;

            if (!isAuthEndpoint) {
              // Coba perpanjang token terlebih dahulu sebelum menganggap sesi hangus
              var keepSession = false;
              if (!isRefreshEndpoint && !alreadyRetried && hasToken) {
                final outcome = await _tryRefreshToken();
                await SessionDiagnostics.log('401 $path refresh=${outcome.name}');
                if (outcome == _RefreshOutcome.success &&
                    _token != null &&
                    _token!.isNotEmpty) {
                  try {
                    final retryOptions = e.requestOptions;
                    retryOptions.extra['_retried401'] = true;
                    retryOptions.headers['Authorization'] = 'Bearer $_token';
                    final retryResponse = await dio.fetch<dynamic>(retryOptions);
                    return handler.resolve(retryResponse);
                  } on DioException catch (retryErr) {
                    if (retryErr.response?.statusCode != 401) {
                      return handler.reject(retryErr);
                    }
                  } catch (_) {}
                } else if (outcome == _RefreshOutcome.transient) {
                  // Server sedang tidak terjangkau (mis. cold start hosting):
                  // sesi disimpan agar pengguna tidak dipaksa login ulang.
                  keepSession = true;
                }
              }

              if (!keepSession) {
                final hadToken = hasToken;
                await clearToken();
                await SessionDiagnostics.log('session cleared after 401 $path');
                if (hadToken && !_isHandlingUnauthorized && onUnauthorized != null) {
                  _isHandlingUnauthorized = true;
                  try {
                    await onUnauthorized!.call();
                  } finally {
                    _isHandlingUnauthorized = false;
                  }
                }
              }
            }
          } else if (statusCode == 403) {
            errorType = ApiErrorType.forbidden;
            userFriendlyMessage = serverMessage ?? 'Anda tidak memiliki hak akses untuk tindakan ini.';
          } else if (statusCode == 404) {
            errorType = ApiErrorType.notFound;
            userFriendlyMessage = serverMessage ?? 'Data atau layanan yang diminta tidak ditemukan.';
          } else if (statusCode != null && statusCode >= 500) {
            errorType = ApiErrorType.serverError;
            userFriendlyMessage = 'Terjadi gangguan internal pada server (500). Silakan coba lagi nanti.';
          } else if (e.type == DioExceptionType.connectionTimeout ||
              e.type == DioExceptionType.receiveTimeout ||
              e.type == DioExceptionType.sendTimeout ||
              e.type == DioExceptionType.connectionError ||
              e.type == DioExceptionType.badCertificate) {
            errorType = ApiErrorType.networkError;
            final rawErr = e.error?.toString();
            userFriendlyMessage = rawErr != null && rawErr.isNotEmpty
                ? 'Tidak dapat terhubung ke server (${e.type.name}): $rawErr'
                : 'Tidak dapat terhubung ke server (${e.type.name}). Periksa koneksi internet Anda.';
          } else if (statusCode == 400) {
            errorType = ApiErrorType.badRequest;
            userFriendlyMessage = serverMessage ?? 'Permintaan data tidak valid.';
          } else {
            errorType = ApiErrorType.unknown;
            userFriendlyMessage = serverMessage ?? (e.message ?? 'Terjadi kesalahan sistem.');
          }

          final apiException = ApiException(
            message: userFriendlyMessage,
            type: errorType,
            statusCode: statusCode,
          );

          return handler.reject(
            DioException(
              requestOptions: e.requestOptions,
              response: e.response,
              type: e.type,
              error: apiException,
              message: userFriendlyMessage,
            ),
          );
        },
      ),
    );
  }

  Future<_RefreshOutcome> _tryRefreshToken() {
    if (_refreshInFlight != null) return _refreshInFlight!;
    final future = _doRefreshToken().whenComplete(() {
      _refreshInFlight = null;
    });
    _refreshInFlight = future;
    return future;
  }

  Future<_RefreshOutcome> _doRefreshToken() async {
    if (_dio == null || !hasToken) return _RefreshOutcome.invalid;
    try {
      final refreshDio = Dio(
        BaseOptions(
          baseUrl: _dio!.options.baseUrl,
          connectTimeout: const Duration(seconds: 10),
          receiveTimeout: const Duration(seconds: 10),
          headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json',
            'Authorization': 'Bearer $_token',
          },
        ),
      );
      final res = await refreshDio.post<dynamic>('/auth/refresh');
      final unwrapped = _unwrap(res.data);
      final newToken = (unwrapped['token'] ?? unwrapped['accessToken']) as String?;
      if (newToken != null && newToken.isNotEmpty) {
        await setToken(newToken);
        return _RefreshOutcome.success;
      }
      return _RefreshOutcome.invalid;
    } on DioException catch (e) {
      final code = e.response?.statusCode;
      if (code == 401 || code == 403) return _RefreshOutcome.invalid;
      return _RefreshOutcome.transient;
    } catch (_) {
      return _RefreshOutcome.transient;
    }
  }

  Dio get dio {
    if (_dio == null) throw StateError('ApiClient belum diinisialisasi.');
    return _dio!;
  }

  bool get hasToken => _token != null && _token!.isNotEmpty;

  Future<void> setToken(String? token) async {
    _token = token;
    await SessionDiagnostics.log(
      token == null ? 'token cleared' : 'token set len=${token.length}',
    );
    if (token == null) {
      await LocalStorage.setString(_tokenKey, '');
    } else {
      await LocalStorage.setString(_tokenKey, token);
    }
    try {
      final file = await _tokenFile();
      if (token == null) {
        if (file.existsSync()) file.deleteSync();
      } else {
        file.writeAsStringSync(token, flush: true);
      }
    } catch (_) {}
  }

  Future<File> _tokenFile() async {
    final dir = await getApplicationSupportDirectory();
    return File('${dir.path}/session_token.txt');
  }

  Future<void> clearToken() => setToken(null);

  Map<String, dynamic> _unwrap(dynamic raw) {
    if (raw is Map<String, dynamic>) {
      if (raw.containsKey('success') && raw.containsKey('data')) {
        final data = raw['data'];
        if (data is Map<String, dynamic>) return data;
        if (data is List) return {'items': data};
        return {'value': data};
      }
      return raw;
    }
    return {};
  }

  Future<Map<String, dynamic>> get(String path, {Map<String, dynamic>? query}) async {
    final response = await dio.get<dynamic>(path, queryParameters: query);
    return _unwrap(response.data);
  }

  Future<Map<String, dynamic>> post(String path, {Map<String, dynamic>? body}) async {
    final response = await dio.post<dynamic>(path, data: body);
    return _unwrap(response.data);
  }

  Future<Map<String, dynamic>> patch(String path, {Map<String, dynamic>? body}) async {
    final response = await dio.patch<dynamic>(path, data: body);
    return _unwrap(response.data);
  }

  Future<Map<String, dynamic>> delete(String path, {Map<String, dynamic>? body}) async {
    final response = await dio.delete<dynamic>(path, data: body);
    return _unwrap(response.data);
  }
}