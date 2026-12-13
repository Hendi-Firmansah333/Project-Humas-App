import 'package:poli_humas/services/api_client.dart';
import 'package:poli_humas/services/local_storage.dart';

class SessionDiagnostics {
  SessionDiagnostics._();

  static const _key = 'session_diag_log';

  static Future<void> log(String event) async {
    final raw = await LocalStorage.getString(_key) ?? '';
    final lines = raw.isEmpty ? <String>[] : raw.split('\n');
    lines.add('${DateTime.now().toIso8601String()} $event');
    while (lines.length > 40) {
      lines.removeAt(0);
    }
    await LocalStorage.setString(_key, lines.join('\n'));
  }

  static Future<String> dump() async {
    final token = await LocalStorage.getString('auth_token');
    final loggedIn = await LocalStorage.getString('is_logged_in');
    final lastActive = await LocalStorage.getString('session_last_active_at');
    final lastRefresh = await LocalStorage.getString('session_last_refresh_at');
    final onboarding = await LocalStorage.getString('onboarding_completed');
    final log = await LocalStorage.getString(_key) ?? '(kosong)';
    return 'token: ${token == null || token.isEmpty ? 'KOSONG' : 'ada (${token.length} char)'}\n'
        'is_logged_in: $loggedIn\n'
        'last_active: $lastActive\n'
        'last_refresh: $lastRefresh\n'
        'onboarding: $onboarding\n'
        'hasToken(memory): ${ApiClient.instance.hasToken}\n'
        'prefs mode: ${LocalStorage.usingMemoryFallback ? 'MEMORY (prefs gagal)' : 'disk'}\n'
        'prefs init error: ${LocalStorage.lastInitError ?? '-'}\n'
        '--- events ---\n$log';
  }
}