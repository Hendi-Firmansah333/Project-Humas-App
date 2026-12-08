import 'package:flutter/foundation.dart';

class ApiConfig {
  ApiConfig._();

  /// true = backend NestJS + PostgreSQL
  static const bool enabled = true;

  /// Ganti IP ini dengan IP Laptop Anda jika via Wi-Fi, 
  /// atau gunakan '10.0.2.2' jika menggunakan Android Emulator,
  /// atau gunakan '127.0.0.1' jika menggunakan HP Fisik + perintah `adb reverse tcp:3001 tcp:3001`
  static const String devHost = String.fromEnvironment(
    'API_HOST',
    defaultValue: '192.168.1.5', // IP Wi-Fi Laptop saat ini
  );

  static const String devUrl = String.fromEnvironment(
    'API_URL',
    defaultValue: 'https://web-yuda-154384.abyte.my.id',
  );

  static const int devPort = 3001;

  /// Google Maps Tile API Key (disamakan dengan maps web)
  static const String googleMapsApiKey = String.fromEnvironment(
    'GOOGLE_MAPS_API_KEY',
    defaultValue: 'AIzaSyAspkC4V1-LjBsDLsWj06GrdkrPhXX2v8g',
  );

  /// Mapbox Access Token - set via --dart-define=MAPBOX_TOKEN=... saat build
  /// Jangan hardcode token di sini, gunakan environment variable
  static const String mapboxAccessToken = String.fromEnvironment(
    'MAPBOX_TOKEN',
    defaultValue: '',  // Set via --dart-define=MAPBOX_TOKEN=<token> saat build
  );

  static String get baseUrl {
    final trimmedUrl = devUrl.trim().replaceFirst(RegExp(r'/+$'), '');
    if (trimmedUrl.isNotEmpty) {
      return trimmedUrl.endsWith('/api') ? trimmedUrl : '$trimmedUrl/api';
    }
    if (kIsWeb) return 'http://localhost:$devPort/api';
    if (defaultTargetPlatform == TargetPlatform.android) {
      // Pada Android Emulator, 'localhost' dialihkan ke '10.0.2.2' (IP host laptop)
      final host = (devHost == 'localhost' || devHost == '127.0.0.1') ? '10.0.2.2' : devHost;
      return 'http://$host:$devPort/api';
    }
    return 'http://127.0.0.1:$devPort/api';
  }
}