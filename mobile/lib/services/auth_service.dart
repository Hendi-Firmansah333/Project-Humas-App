import 'package:dio/dio.dart';
import 'package:poli_humas/config/api_config.dart';
import 'package:poli_humas/services/api_client.dart';
import 'package:poli_humas/services/api_service.dart';
import 'package:poli_humas/services/fcm_service.dart';
import 'package:poli_humas/services/live_location_sync_service.dart';
import 'package:poli_humas/services/local_storage.dart';
import 'package:poli_humas/services/realtime_sync_service.dart';
import 'package:poli_humas/services/session_diagnostics.dart';
import 'package:poli_humas/services/user_profile_service.dart';

class PasswordValidationResult {
  const PasswordValidationResult({required this.isValid, this.message});

  final bool isValid;
  final String? message;
}

class AuthService {
  AuthService._();

  static final AuthService instance = AuthService._();

  static const defaultPassword = 'Humas@123';
  static const _passwordKey = 'user_password';
  static const _loggedInKey = 'is_logged_in';
  static const _rememberMeKey = 'login_remember_me';
  static const _rememberedUsernameKey = 'login_remembered_username';
  static const _lastActiveAtKey = 'session_last_active_at';
  static const _lastRefreshAtKey = 'session_last_refresh_at';
  static const Duration sessionInactivityLimit = Duration(days: 30);
  static const Duration _tokenRefreshInterval = Duration(hours: 12);

  String _password = defaultPassword;
  bool _isLoggedIn = false;

  Future<void> load() async {
    _password = await LocalStorage.getString(_passwordKey) ?? defaultPassword;
    _isLoggedIn = (await LocalStorage.getString(_loggedInKey)) == 'true';

    // Cek masa tidak aktif 30 hari: jika melebihi 30 hari tidak dibuka, paksa login ulang
    if (isLoggedIn) {
      final expired = await isSessionExpiredByInactivity();
      await SessionDiagnostics.log('load inactivityExpired=$expired');
      if (expired) {
        await clearSessionLocal();
      } else {
        await touchSession();
      }
    }
  }

  Future<bool> isSessionExpiredByInactivity() async {
    final raw = await LocalStorage.getString(_lastActiveAtKey);
    if (raw == null || raw.isEmpty) {
      // Sesi lama sebelum fitur ini ada: tandai aktif mulai sekarang
      await touchSession();
      return false;
    }
    final lastActive = DateTime.tryParse(raw);
    if (lastActive == null) return false;
    return DateTime.now().difference(lastActive) > sessionInactivityLimit;
  }

  /// Catat waktu terakhir aplikasi digunakan agar sesi tetap aktif selama dipakai dalam 30 hari.
  Future<void> touchSession() async {
    await LocalStorage.setString(
      _lastActiveAtKey,
      DateTime.now().toIso8601String(),
    );
  }

  /// Perpanjang token JWT secara senyap jika sudah melewati interval refresh (sliding 30 hari).
  Future<void> refreshSessionIfNeeded() async {
    if (!ApiConfig.enabled || !ApiClient.instance.hasToken) return;
    await touchSession();
    final rawLast = await LocalStorage.getString(_lastRefreshAtKey);
    final lastRefresh = rawLast != null ? DateTime.tryParse(rawLast) : null;
    if (lastRefresh != null &&
        DateTime.now().difference(lastRefresh) < _tokenRefreshInterval) {
      return;
    }
    try {
      final res = await ApiService.instance.refreshToken();
      final newToken = (res['token'] ?? res['accessToken']) as String?;
      if (newToken != null && newToken.isNotEmpty) {
        await ApiClient.instance.setToken(newToken);
        await LocalStorage.setString(
          _lastRefreshAtKey,
          DateTime.now().toIso8601String(),
        );
      }
    } catch (_) {
      // Biarkan token lama tetap dipakai jika sedang offline; 401 ditangani interceptor
    }
  }

  Future<void> clearSessionLocal() async {
    await ApiClient.instance.clearToken();
    await UserProfileService.instance.clear();
    await setLoggedIn(false);
    await LocalStorage.setString(_lastActiveAtKey, '');
    await LocalStorage.setString(_lastRefreshAtKey, '');
  }

  Future<({bool rememberMe, String username})> getRememberedCredentials() async {
    final rememberMe = (await LocalStorage.getBool(_rememberMeKey)) == true;
    final username = rememberMe ? (await LocalStorage.getString(_rememberedUsernameKey) ?? '') : '';
    return (rememberMe: rememberMe, username: username);
  }

  Future<void> saveRememberedCredentials({
    required bool rememberMe,
    required String username,
  }) async {
    await LocalStorage.setBool(_rememberMeKey, rememberMe);
    await LocalStorage.setString(_rememberedUsernameKey, rememberMe ? username.trim() : '');
  }

  bool verifyPassword(String password) => _password == password;

  bool get isLoggedIn {
    if (ApiConfig.enabled) return isLoggedInWithApi;
    return _isLoggedIn;
  }

  bool get isLoggedInWithApi => ApiConfig.enabled && ApiClient.instance.hasToken;

  Future<void> setLoggedIn(bool value) async {
    _isLoggedIn = value;
    await LocalStorage.setString(_loggedInKey, value ? 'true' : 'false');
  }

  Future<String?> loginRemote({
    required String username,
    required String password,
  }) async {
    if (!ApiConfig.enabled) return null;
    try {
      final result = await ApiService.instance.login(username, password);
      final token = (result['token'] ?? result['accessToken']) as String?;
      if (token == null || token.isEmpty) {
        return 'Login gagal. Token tidak diterima.';
      }
      await ApiClient.instance.setToken(token);
      Map<String, dynamic>? user;
      if (result['user'] is Map<String, dynamic>) {
        user = result['user'] as Map<String, dynamic>;
      } else {
        user = await ApiService.instance.fetchProfile();
      }
      final role = user['role'] as String? ?? 'USER';
      if (role == 'ADMIN' || role == 'SUPER_ADMIN') {
        await ApiClient.instance.clearToken();
        return 'Akses mobile hanya untuk Anggota Humas. Admin dan Kepala Humas menggunakan aplikasi web.';
      }
      await UserProfileService.instance.syncFromApi(user);
      await setLoggedIn(true);
      await touchSession();
      await LocalStorage.setString(
        _lastRefreshAtKey,
        DateTime.now().toIso8601String(),
      );
      await LocalStorage.setString('app_data_cache', '');
      LiveLocationSyncService.instance.start();
      await FcmService.instance.syncTokenWithBackend();
      return null;
    } on DioException catch (e) {
      final data = e.response?.data;
      if (data is Map && data['errors'] is Map) {
        final errors = data['errors'] as Map;
        final usernameErrors = errors['username'];
        if (usernameErrors is List && usernameErrors.isNotEmpty) {
          return usernameErrors.first.toString();
        }
      }
      if (data is Map && data['message'] is String) {
        return data['message'] as String;
      }
      final detail = e.error?.toString() ?? e.message ?? e.type.name;
      return 'Tidak dapat terhubung ke server (${e.type.name}): $detail';
    } catch (e) {
      return 'Login gagal: $e';
    }
  }

  Future<void> logoutRemote() async {
    RealtimeSyncService.instance.stop();
    await FcmService.instance.unregisterTokenFromBackend();
    await LiveLocationSyncService.instance.stop(markOffline: true);
    if (ApiClient.instance.hasToken) {
      try {
        await ApiClient.instance.post('/auth/logout');
      } catch (_) {}
      await ApiClient.instance.clearToken();
    }
    await UserProfileService.instance.clear();
    await setLoggedIn(false);
    await LocalStorage.setString(_lastActiveAtKey, '');
    await LocalStorage.setString(_lastRefreshAtKey, '');
  }

  PasswordValidationResult validateNewPassword({
    required String oldPassword,
    required String newPassword,
    required String confirmPassword,
    bool verifyLocalOldPassword = false,
  }) {
    if (oldPassword.isEmpty) {
      return const PasswordValidationResult(isValid: false, message: 'Password lama wajib diisi.');
    }
    if (verifyLocalOldPassword && _password != oldPassword) {
      return const PasswordValidationResult(
        isValid: false,
        message: 'Password lama tidak sesuai.',
      );
    }
    if (newPassword.length < 8) {
      return const PasswordValidationResult(
        isValid: false,
        message: 'Password baru minimal 8 karakter.',
      );
    }
    if (!RegExp(r'[A-Z]').hasMatch(newPassword)) {
      return const PasswordValidationResult(
        isValid: false,
        message: 'Password baru harus mengandung huruf besar.',
      );
    }
    if (!RegExp(r'[a-z]').hasMatch(newPassword)) {
      return const PasswordValidationResult(
        isValid: false,
        message: 'Password baru harus mengandung huruf kecil.',
      );
    }
    if (!RegExp(r'[0-9]').hasMatch(newPassword)) {
      return const PasswordValidationResult(
        isValid: false,
        message: 'Password baru harus mengandung angka.',
      );
    }
    if (newPassword == oldPassword) {
      return const PasswordValidationResult(
        isValid: false,
        message: 'Password baru harus berbeda dari password lama.',
      );
    }
    if (newPassword != confirmPassword) {
      return const PasswordValidationResult(
        isValid: false,
        message: 'Konfirmasi password tidak cocok.',
      );
    }
    return const PasswordValidationResult(isValid: true);
  }

  Future<String?> changePasswordRemote({
    required String oldPassword,
    required String newPassword,
    required String confirmPassword,
  }) async {
    final useRemote = ApiService.instance.isAvailable;
    final validation = validateNewPassword(
      oldPassword: oldPassword,
      newPassword: newPassword,
      confirmPassword: confirmPassword,
      verifyLocalOldPassword: !useRemote,
    );
    if (!validation.isValid) {
      return validation.message ?? 'Data password tidak valid.';
    }

    if (useRemote) {
      try {
        await ApiService.instance.changeMyPassword(
          currentPassword: oldPassword,
          newPassword: newPassword,
          confirmPassword: confirmPassword,
        );
        return null;
      } on DioException catch (e) {
        final data = e.response?.data;
        if (data is Map && data['message'] != null) {
          final msg = data['message'];
          return msg is List ? msg.join(', ') : msg.toString();
        }
        return e.message ?? 'Gagal memperbarui password ke server.';
      } catch (e) {
        return e.toString().replaceFirst('Exception: ', '');
      }
    }

    _password = newPassword;
    await LocalStorage.setString(_passwordKey, _password);
    return null;
  }

  Future<bool> changePassword({
    required String oldPassword,
    required String newPassword,
    required String confirmPassword,
  }) async {
    final error = await changePasswordRemote(
      oldPassword: oldPassword,
      newPassword: newPassword,
      confirmPassword: confirmPassword,
    );
    return error == null;
  }
}