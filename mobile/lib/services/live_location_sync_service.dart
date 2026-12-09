import 'dart:async';
import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:poli_humas/config/api_config.dart';
import 'package:poli_humas/services/api_client.dart';
import 'package:poli_humas/services/api_service.dart';
import 'package:poli_humas/services/app_settings_service.dart';
import 'package:poli_humas/services/legal_consent_service.dart';
import 'package:poli_humas/services/location_service.dart';
import 'package:poli_humas/services/local_storage.dart';
import 'package:poli_humas/theme/app_colors.dart';

/// Mengirim koordinat GPS anggota humas ke backend agar web admin dapat memantau.
/// Sesuai dengan UU PDP No. 27/2022 Pasal 20: Mewajibkan persetujuan eksplisit (consent) pengguna.
class LiveLocationSyncService {
  LiveLocationSyncService._() {
    _lastLocationEnabled = AppSettingsService.instance.locationEnabled;
    AppSettingsService.instance.addListener(_onSettingsChanged);
  }

  static final LiveLocationSyncService instance = LiveLocationSyncService._();

  static const _syncInterval = Duration(seconds: 30);
  static const _consentKey = 'user_location_consent_pdp';
  static const _consentVersionKey = 'user_location_consent_pdp_version';
  /// Naikkan versi ini HANYA jika ada pembaruan ketentuan UU PDP yang mewajibkan persetujuan ulang.
  static const String currentConsentVersion = '1.0';

  Timer? _timer;
  bool _syncing = false;
  bool _isPrompting = false;
  late bool _lastLocationEnabled;
  double? _lastLatitude;
  double? _lastLongitude;
  String? _lastAddress;

  bool get isRunning => _timer != null;

  void _onSettingsChanged() {
    final enabled = AppSettingsService.instance.locationEnabled;
    if (enabled == _lastLocationEnabled) return;
    _lastLocationEnabled = enabled;
    if (!enabled) {
      unawaited(stop(markOffline: true));
    } else {
      unawaited(start());
    }
  }

  /// Memeriksa status persetujuan pelacakan lokasi (UU PDP) untuk versi ketentuan aktif.
  Future<bool> hasConsent() async {
    return LegalConsentService.instance.hasAcceptedCurrentPolicy();
  }

  /// Menyimpan status persetujuan pengguna beserta versi ketentuan UU PDP.
  Future<void> setConsent(bool consent) async {
    await LocalStorage.setBool(_consentKey, consent);
    if (consent) {
      await LocalStorage.setString(_consentVersionKey, currentConsentVersion);
      await LegalConsentService.instance.acceptCurrentPolicy();
    } else {
      await LocalStorage.setString(_consentVersionKey, '');
      await stop(markOffline: true);
    }
  }

  /// Menampilkan dialog persetujuan UU PDP hanya jika belum pernah disetujui.
  /// Jika kebijakan sudah disetujui, hanya memeriksa/meminta izin lokasi Android (status terpisah).
  Future<bool> ensureConsent(BuildContext context, {bool forcePromptIfDenied = false}) async {
    if (await hasConsent()) {
      if (forcePromptIfDenied) {
        final perm = await LegalConsentService.instance.requestLocationPermission();
        return perm == LocationPermission.whileInUse ||
            perm == LocationPermission.always;
      }
      return true;
    }

    final existing = await LocalStorage.getBool(_consentKey);
    final savedVersion = await LocalStorage.getString(_consentVersionKey);
    final isOutdatedVersion =
        savedVersion != null && savedVersion.isNotEmpty && savedVersion != currentConsentVersion;

    if (existing == false && !forcePromptIfDenied && !isOutdatedVersion) {
      return false;
    }

    if (_isPrompting || !context.mounted) return false;
    _isPrompting = true;

    try {
      final agreed = await showDialog<bool>(
        context: context,
        barrierDismissible: false,
        builder: (ctx) => AlertDialog(
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
          title: const Row(
            children: [
              Icon(Icons.security, color: AppColors.primary),
              SizedBox(width: 8),
              Expanded(
                child: Text(
                  'Persetujuan Privasi Lokasi',
                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
                ),
              ),
            ],
          ),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (isOutdatedVersion) ...[
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  margin: const EdgeInsets.only(bottom: 10),
                  decoration: BoxDecoration(
                    color: const Color(0xFFE0F2FE),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: const Text(
                    'Terdapat pembaruan ketentuan privasi (v$currentConsentVersion). Mohon tinjau dan setujui kembali.',
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w600,
                      color: Color(0xFF0369A1),
                    ),
                  ),
                ),
              ],
              const Text(
                'Berdasarkan UU Perlindungan Data Pribadi (UU PDP No. 27/2022 Pasal 20):',
                style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: Colors.black87),
              ),
              const SizedBox(height: 8),
              const Text(
                'Aplikasi HUMAS POLINELA membutuhkan izin Anda untuk memantau koordinat lokasi tim secara berkala (tiap 30 detik) secara real-time.\n\n'
                'Tujuan Pemrosesan:\n'
                '• Monitoring keamanan & koordinasi tugas liputan aktif.\n'
                '• Validasi kehadiran saat penugasan lapangan di lingkungan kampus.\n\n'
                'Data lokasi hanya dapat diakses oleh Admin Humas & Kepala Humas Polinela selama penugasan dan tidak dibagikan ke pihak ketiga.',
                style: TextStyle(fontSize: 12, color: Colors.black54, height: 1.4),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Tolak', style: TextStyle(color: Colors.grey)),
            ),
            ElevatedButton(
              style: ElevatedButton.styleFrom(
                backgroundColor: AppColors.primary,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
              ),
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Setuju & Izinkan', style: TextStyle(color: Colors.white)),
            ),
          ],
        ),
      );

      final result = agreed ?? false;
      await setConsent(result);
      if (!result) {
        await AppSettingsService.instance.setLocation(false);
      }
      return result;
    } finally {
      _isPrompting = false;
    }
  }

  /// Memulai sinkronisasi lokasi dengan validasi consent dan preferensi pengaturan
  Future<void> start() async {
    if (!ApiConfig.enabled || !ApiClient.instance.hasToken) return;
    if (!AppSettingsService.instance.locationEnabled) return;

    final consent = await hasConsent();
    if (!consent) {
      // Pelacakan tidak aktif jika pengguna belum memberikan persetujuan (UU PDP)
      return;
    }

    // Cek izin lokasi Android tanpa mengulang dialog persetujuan undang-undang
    if (!await LegalConsentService.instance.hasAndroidLocationPermission()) {
      return;
    }

    stop(markOffline: false);
    _pushLocation();
    _timer = Timer.periodic(_syncInterval, (_) => _pushLocation());
  }

  Future<void> stop({bool markOffline = true}) async {
    _timer?.cancel();
    _timer = null;
    if (markOffline &&
        ApiConfig.enabled &&
        ApiClient.instance.hasToken &&
        _lastLatitude != null &&
        _lastLongitude != null) {
      try {
        await ApiService.instance.syncLocation(
          latitude: _lastLatitude!,
          longitude: _lastLongitude!,
          address: _lastAddress ?? 'Tidak aktif',
          isOnline: false,
        );
      } catch (_) {}
    }
  }

  Future<void> pushNow() async {
    if (!AppSettingsService.instance.locationEnabled) return;
    final consent = await hasConsent();
    if (!consent) return;
    await _pushLocation();
  }

  Future<void> _pushLocation() async {
    if (!ApiConfig.enabled || !ApiClient.instance.hasToken || _syncing) return;
    if (!AppSettingsService.instance.locationEnabled) return;
    final consent = await hasConsent();
    if (!consent) return;

    _syncing = true;
    try {
      final position = await LocationService.instance.getCurrentPosition();
      final address =
          'Lokasi lapangan (${position.latitude.toStringAsFixed(4)}, ${position.longitude.toStringAsFixed(4)})';
      _lastLatitude = position.latitude;
      _lastLongitude = position.longitude;
      _lastAddress = address;

      await ApiService.instance.syncLocation(
        latitude: position.latitude,
        longitude: position.longitude,
        address: address,
        isOnline: true,
      );
    } catch (_) {
      // GPS tidak tersedia — biarkan lokasi terakhir tetap tersimpan.
    } finally {
      _syncing = false;
    }
  }
}