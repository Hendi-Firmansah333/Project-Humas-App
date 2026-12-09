import 'package:flutter_test/flutter_test.dart';
import 'package:poli_humas/providers/app_data_provider.dart';
import 'package:poli_humas/services/api_client.dart';
import 'package:poli_humas/services/app_settings_service.dart';
import 'package:poli_humas/services/auth_service.dart';
import 'package:poli_humas/services/legal_consent_service.dart';
import 'package:poli_humas/services/live_location_sync_service.dart';
import 'package:poli_humas/services/local_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUpAll(() async {
    SharedPreferences.setMockInitialValues({});
    await AppSettingsService.instance.load();
  });

  group('Remember Me & AppSettings integration', () {
    test('saveRememberedCredentials persists and clears username without password', () async {
      await AuthService.instance.saveRememberedCredentials(
        rememberMe: true,
        username: ' humas_staff ',
      );

      final saved = await AuthService.instance.getRememberedCredentials();
      expect(saved.rememberMe, isTrue);
      expect(saved.username, equals('humas_staff'));

      await AuthService.instance.saveRememberedCredentials(
        rememberMe: false,
        username: 'humas_staff',
      );

      final cleared = await AuthService.instance.getRememberedCredentials();
      expect(cleared.rememberMe, isFalse);
      expect(cleared.username, isEmpty);
    });

    test('setNotifications toggles unread badge count while keeping cached notifications', () async {
      await AppSettingsService.instance.setNotifications(true);
      final provider = AppDataProvider();
      addTearDown(provider.dispose);

      await provider.initCacheOnly();
      final baselineUnread = provider.unreadNotificationCount;
      expect(baselineUnread, greaterThan(0));
      expect(provider.notificationsState.items, isNotEmpty);

      await AppSettingsService.instance.setNotifications(false);
      expect(AppSettingsService.instance.notificationsEnabled, isFalse);
      expect(provider.unreadNotificationCount, equals(0));
      expect(provider.notificationsState.items, isNotEmpty);

      await AppSettingsService.instance.setNotifications(true);
      expect(AppSettingsService.instance.notificationsEnabled, isTrue);
      expect(provider.unreadNotificationCount, equals(baselineUnread));
    });

    test('setLocation(false) persists setting and keeps LiveLocationSyncService stopped', () async {
      await AppSettingsService.instance.setLocation(true);
      await AppSettingsService.instance.setLocation(false);

      expect(AppSettingsService.instance.locationEnabled, isFalse);
      expect(await LocalStorage.getString('settings_location'), equals('false'));

      await LiveLocationSyncService.instance.start();
      expect(LiveLocationSyncService.instance.isRunning, isFalse);
    });

    test('persistent session survives restart within 30 days and expires after 31 days inactive', () async {
      await ApiClient.instance.setToken('jwt_test_token_123');
      await AuthService.instance.setLoggedIn(true);
      await LocalStorage.setString(
        'session_last_active_at',
        DateTime.now().subtract(const Duration(days: 29)).toIso8601String(),
      );

      await ApiClient.instance.init();
      await AuthService.instance.load();
      expect(ApiClient.instance.hasToken, isTrue);
      expect(AuthService.instance.isLoggedIn, isTrue);

      await LocalStorage.setString(
        'session_last_active_at',
        DateTime.now().subtract(const Duration(days: 31)).toIso8601String(),
      );
      await ApiClient.instance.init();
      await AuthService.instance.load();
      expect(ApiClient.instance.hasToken, isFalse);
      expect(AuthService.instance.isLoggedIn, isFalse);
    });

    test('UU PDP legal consent remains valid across restarts for current version', () async {
      await LegalConsentService.instance.acceptCurrentPolicy();
      expect(await LegalConsentService.instance.hasAcceptedCurrentPolicy(), isTrue);
      expect(await LiveLocationSyncService.instance.hasConsent(), isTrue);
      expect(
        await LocalStorage.getString('legal_consent_version'),
        equals(LegalConsentService.currentPolicyVersion),
      );
      expect(await LegalConsentService.instance.isPolicyUpdateRequired(), isFalse);
    });
  });
}

