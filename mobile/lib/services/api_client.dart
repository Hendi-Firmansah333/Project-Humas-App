import 'package:dio/dio.dart';
import 'package:poli_humas/config/api_config.dart';
import 'package:poli_humas/services/local_storage.dart';

enum ApiErrorType {
  unauthorized,
  forbidden,
  notFound,
  badRequest,
  serverError,
  networkError,
  unknown,
}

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
  Future<bool>? _refreshInFlight;

  Future<void> init() async {
    await LocalStorage.init();
    _token = await LocalStorage.getString(_tokenKey);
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
              if (!isRefreshEndpoint && !alreadyRetried && hasToken) {
                final refreshed = await _tryRefreshToken();
                if (refreshed && _token != null && _token!.isNotEmpty) {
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
                }
              }

              final hadToken = hasToken;
              await clearToken();
              if (hadToken && !_isHandlingUnauthorized && onUnauthorized != null) {
                _isHandlingUnauthorized = true;
                try {
                  await onUnauthorized!.call();
                } finally {
                  _isHandlingUnauthorized = false;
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

  Future<bool> _tryRefreshToken() {
    if (_refreshInFlight != null) return _refreshInFlight!;
    final future = _doRefreshToken().whenComplete(() {
      _refreshInFlight = null;
    });
    _refreshInFlight = future;
    return future;
  }

  Future<bool> _doRefreshToken() async {
    if (_dio == null || !hasToken) return false;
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
        return true;
      }
      return false;
    } catch (_) {
      return false;
    }
  }

  Dio get dio {
    if (_dio == null) throw StateError('ApiClient belum diinisialisasi.');
    return _dio!;
  }

  bool get hasToken => _token != null && _token!.isNotEmpty;

  Future<void> setToken(String? token) async {
    _token = token;
    if (token == null) {
      await LocalStorage.setString(_tokenKey, '');
    } else {
      await LocalStorage.setString(_tokenKey, token);
    }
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