import 'package:flutter/foundation.dart';
import 'package:geolocator/geolocator.dart';
import 'package:poli_humas/services/fcm_service.dart';
import 'package:poli_humas/services/local_storage.dart';

/// Mengelola status persetujuan Ketentuan Penggunaan, Kebijakan Privasi, dan UU PDP
/// secara TERPISAH dari status izin runtime perangkat Android (Lokasi / Notifikasi).
class LegalConsentService {
  LegalConsentService._();

  static final LegalConsentService instance = LegalConsentService._();

  static const String _acceptedKey = 'legal_consent_accepted';
  static const String _versionKey = 'legal_consent_version';
  static const String _acceptedAtKey = 'legal_consent_accepted_at';

  // Kunci lama agar pengguna existing yang sudah menyetujui v1.0 tidak diminta ulang
  static const String _legacyConsentKey = 'user_location_consent_pdp';
  static const String _legacyVersionKey = 'user_location_consent_pdp_version';

  /// Naikkan versi ini HANYA ketika ada pembaruan kebijakan/undang-undang yang wajib disetujui ulang.
  static const String currentPolicyVersion = '1.0';

  /// True jika pengguna sudah menyetujui kebijakan versi aktif.
  /// Tidak dipengaruhi oleh apakah izin GPS/notifikasi Android sedang dicabut di Settings.
  Future<bool> hasAcceptedCurrentPolicy() async {
    final accepted = await LocalStorage.getBool(_acceptedKey);
    final savedVersion = await LocalStorage.getString(_versionKey);
    if (accepted == true && savedVersion == currentPolicyVersion) {
      return true;
    }

    // Migrasi mulus dari skema persetujuan lama v1.0
    final legacyAccepted = await LocalStorage.getBool(_legacyConsentKey);
    final legacyVersion = await LocalStorage.getString(_legacyVersionKey);
    if (legacyAccepted == true &&
        (legacyVersion == null ||
            legacyVersion.isEmpty ||
            legacyVersion == currentPolicyVersion)) {
      await acceptCurrentPolicy();
      return true;
    }

    return false;
  }

  /// True jika sebelumnya pernah menyetujui versi lama, namun sekarang versi kebijakan diperbarui.
  Future<bool> isPolicyUpdateRequired() async {
    final accepted = await LocalStorage.getBool(_acceptedKey);
    final savedVersion = await LocalStorage.getString(_versionKey);
    return accepted == true &&
        savedVersion != null &&
        savedVersion.isNotEmpty &&
        savedVersion != currentPolicyVersion;
  }

  /// Menyimpan status persetujuan pengguna secara permanen ke LocalStorage.
  Future<void> acceptCurrentPolicy() async {
    await LocalStorage.setBool(_acceptedKey, true);
    await LocalStorage.setString(_versionKey, currentPolicyVersion);
    await LocalStorage.setString(
      _acceptedAtKey,
      DateTime.now().toIso8601String(),
    );
    await LocalStorage.setBool(_legacyConsentKey, true);
    await LocalStorage.setString(_legacyVersionKey, currentPolicyVersion);
  }

  /// Status izin lokasi Android saat ini (terpisah dari persetujuan kebijakan).
  Future<LocationPermission> checkLocationPermission() async {
    if (kIsWeb) return LocationPermission.whileInUse;
    try {
      return await Geolocator.checkPermission();
    } catch (_) {
      return LocationPermission.denied;
    }
  }

  Future<bool> hasAndroidLocationPermission() async {
    final perm = await checkLocationPermission();
    return perm == LocationPermission.always ||
        perm == LocationPermission.whileInUse;
  }

  /// Meminta izin lokasi Android tanpa mengubah status persetujuan undang-undang/kebijakan.
  Future<LocationPermission> requestLocationPermission() async {
    if (kIsWeb) return LocationPermission.whileInUse;
    try {
      var perm = await Geolocator.checkPermission();
      if (perm == LocationPermission.denied) {
        perm = await Geolocator.requestPermission();
      }
      return perm;
    } catch (_) {
      return LocationPermission.denied;
    }
  }

  /// Meminta izin notifikasi Android 13+ (POST_NOTIFICATIONS).
  Future<void> requestNotificationPermission() async {
    await FcmService.instance.requestPermissions();
  }
}
