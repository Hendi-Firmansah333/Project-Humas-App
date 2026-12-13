import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:geolocator/geolocator.dart';
import 'package:path_provider/path_provider.dart';
import 'package:poli_humas/services/fcm_service.dart';
import 'package:poli_humas/services/local_storage.dart';
import 'package:poli_humas/services/user_profile_service.dart';

/// Mengelola status persetujuan Ketentuan Penggunaan, Kebijakan Privasi, dan UU PDP
/// secara TERPISAH dari status izin runtime perangkat Android (Lokasi / Notifikasi).
/// Status persetujuan disimpan per akun anggota sehingga setiap anggota hanya
/// diminta menyetujui satu kali saat login pertama (atau saat versi kebijakan naik).
class LegalConsentService {
  LegalConsentService._();

  static final LegalConsentService instance = LegalConsentService._();

  static const String _acceptedKeyBase = 'legal_consent_accepted';
  static const String _versionKeyBase = 'legal_consent_version';
  static const String _acceptedAtKeyBase = 'legal_consent_accepted_at';

  // Kunci lama (global/perangkat) agar pengguna existing yang sudah menyetujui tidak diminta ulang
  static const String _legacyConsentKey = 'user_location_consent_pdp';
  static const String _legacyVersionKey = 'user_location_consent_pdp_version';

  /// Naikkan versi ini HANYA ketika ada pembaruan kebijakan/undang-undang yang wajib disetujui ulang.
  static const String currentPolicyVersion = '1.0';

  /// Suffix kunci berdasarkan akun yang sedang login (per-anggota).
  String get _scope {
    final id = UserProfileService.instance.profile.id;
    return id != null ? '_u$id' : '';
  }

  String get _acceptedKey => '$_acceptedKeyBase$_scope';
  String get _versionKey => '$_versionKeyBase$_scope';
  String get _acceptedAtKey => '$_acceptedAtKeyBase$_scope';

  /// True jika pengguna sudah menyetujui kebijakan versi aktif.
  /// Tidak dipengaruhi oleh apakah izin GPS/notifikasi Android sedang dicabut di Settings.
  Future<bool> hasAcceptedCurrentPolicy() async {
    final accepted = await LocalStorage.getBool(_acceptedKey);
    final savedVersion = await LocalStorage.getString(_versionKey);
    if (accepted == true && savedVersion == currentPolicyVersion) {
      return true;
    }

    // Migrasi mulus: persetujuan lama (global perangkat / skema v1.0) dipindahkan
    // ke kunci per-akun agar anggota existing tidak diminta menyetujui ulang.
    if (_scope.isNotEmpty) {
      final globalAccepted = await LocalStorage.getBool(_acceptedKeyBase);
      final globalVersion = await LocalStorage.getString(_versionKeyBase);
      if (globalAccepted == true && globalVersion == currentPolicyVersion) {
        await acceptCurrentPolicy();
        return true;
      }
    }

    final legacyAccepted = await LocalStorage.getBool(_legacyConsentKey);
    final legacyVersion = await LocalStorage.getString(_legacyVersionKey);
    if (legacyAccepted == true &&
        (legacyVersion == null ||
            legacyVersion.isEmpty ||
            legacyVersion == currentPolicyVersion)) {
      await acceptCurrentPolicy();
      return true;
    }

    // SharedPreferences pernah gagal persist di sebagian perangkat Android;
    // salinan file menjadi bukti persetujuan agar tidak diminta ulang.
    final fileVersion = await _readConsentFileVersion();
    if (fileVersion == currentPolicyVersion) {
      await acceptCurrentPolicy();
      return true;
    }

    return false;
  }

  /// True jika sebelumnya pernah menyetujui versi lama, namun sekarang versi kebijakan diperbarui.
  Future<bool> isPolicyUpdateRequired() async {
    final accepted = await LocalStorage.getBool(_acceptedKey);
    final savedVersion = await LocalStorage.getString(_versionKey);
    if (accepted == true &&
        savedVersion != null &&
        savedVersion.isNotEmpty &&
        savedVersion != currentPolicyVersion) {
      return true;
    }
    // Cek juga persetujuan lama (global/legacy) untuk menentukan banner pembaruan
    final globalAccepted = await LocalStorage.getBool(_acceptedKeyBase);
    final globalVersion = await LocalStorage.getString(_versionKeyBase);
    if (globalAccepted == true &&
        globalVersion != null &&
        globalVersion.isNotEmpty &&
        globalVersion != currentPolicyVersion) {
      return true;
    }
    final legacyAccepted = await LocalStorage.getBool(_legacyConsentKey);
    final legacyVersion = await LocalStorage.getString(_legacyVersionKey);
    if (legacyAccepted == true &&
        legacyVersion != null &&
        legacyVersion.isNotEmpty &&
        legacyVersion != currentPolicyVersion) {
      return true;
    }
    final fileVersion = await _readConsentFileVersion();
    return fileVersion != null &&
        fileVersion.isNotEmpty &&
        fileVersion != currentPolicyVersion;
  }

  /// Menyimpan status persetujuan pengguna secara permanen ke LocalStorage (per akun).
  Future<void> acceptCurrentPolicy() async {
    await LocalStorage.setBool(_acceptedKey, true);
    await LocalStorage.setString(_versionKey, currentPolicyVersion);
    await LocalStorage.setString(
      _acceptedAtKey,
      DateTime.now().toIso8601String(),
    );
    // Kunci global ikut ditulis agar pemeriksaan tidak bergantung pada
    // apakah profil akun sudah termuat saat pengecekan.
    if (_scope.isNotEmpty) {
      await LocalStorage.setBool(_acceptedKeyBase, true);
      await LocalStorage.setString(_versionKeyBase, currentPolicyVersion);
    }
    if (!kIsWeb) {
      try {
        final file = await _consentFile();
        file.writeAsStringSync(currentPolicyVersion, flush: true);
      } catch (_) {}
    }
  }

  Future<File> _consentFile() async {
    final dir = await getApplicationSupportDirectory();
    return File('${dir.path}/legal_consent.txt');
  }

  Future<String?> _readConsentFileVersion() async {
    if (kIsWeb) return null;
    try {
      final file = await _consentFile();
      if (!file.existsSync()) return null;
      final saved = file.readAsStringSync().trim();
      return saved.isEmpty ? null : saved;
    } catch (_) {
      return null;
    }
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
