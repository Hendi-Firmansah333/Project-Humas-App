import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:poli_humas/screens/main_shell.dart';
import 'package:poli_humas/services/app_settings_service.dart';
import 'package:poli_humas/services/fcm_service.dart';
import 'package:poli_humas/services/legal_consent_service.dart';
import 'package:poli_humas/services/live_location_sync_service.dart';
import 'package:poli_humas/theme/app_colors.dart';

class LegalConsentScreen extends StatefulWidget {
  const LegalConsentScreen({
    super.key,
    this.isPolicyUpdate = false,
  });

  final bool isPolicyUpdate;

  @override
  State<LegalConsentScreen> createState() => _LegalConsentScreenState();
}

class _LegalConsentScreenState extends State<LegalConsentScreen> {
  bool _agreed = false;
  bool _isSubmitting = false;
  LocationPermission _locationPermission = LocationPermission.denied;

  @override
  void initState() {
    super.initState();
    _loadPermissionStatus();
  }

  Future<void> _loadPermissionStatus() async {
    final perm = await LegalConsentService.instance.checkLocationPermission();
    if (!mounted) return;
    setState(() => _locationPermission = perm);
  }

  bool get _hasLocationGranted =>
      _locationPermission == LocationPermission.whileInUse ||
      _locationPermission == LocationPermission.always;

  Future<void> _requestLocationOnly() async {
    final perm = await LegalConsentService.instance.requestLocationPermission();
    if (!mounted) return;
    setState(() => _locationPermission = perm);
  }

  Future<void> _handleContinue() async {
    if (!_agreed || _isSubmitting) return;
    setState(() => _isSubmitting = true);

    try {
      // 1. Simpan persetujuan kebijakan & UU PDP secara permanen (terpisah dari izin OS)
      await LegalConsentService.instance.acceptCurrentPolicy();

      // 2. Minta izin perangkat Android yang diperlukan (Lokasi & Notifikasi)
      await LegalConsentService.instance.requestNotificationPermission();
      final locPerm =
          await LegalConsentService.instance.requestLocationPermission();
      final locGranted = locPerm == LocationPermission.whileInUse ||
          locPerm == LocationPermission.always;

      // 3. Sinkronkan token FCM & aktifkan live location jika diizinkan
      await FcmService.instance.syncTokenWithBackend();
      if (locGranted && AppSettingsService.instance.locationEnabled) {
        await LiveLocationSyncService.instance.start();
      }

      if (!mounted) return;
      Navigator.of(context).pushReplacement(
        MaterialPageRoute(builder: (_) => const MainShell()),
      );
    } finally {
      if (mounted) {
        setState(() => _isSubmitting = false);
      }
    }
  }

  TextStyle _pj(double size, FontWeight weight, Color color, {double? height}) {
    return GoogleFonts.plusJakartaSans(
      fontSize: size,
      fontWeight: weight,
      color: color,
      height: height,
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      body: SafeArea(
        child: Column(
          children: [
            Expanded(
              child: ListView(
                padding: const EdgeInsets.fromLTRB(20, 20, 20, 20),
                children: [
                  Row(
                    children: [
                      Container(
                        width: 44,
                        height: 44,
                        decoration: BoxDecoration(
                          color: const Color(0xFF0B2F42),
                          borderRadius: BorderRadius.circular(14),
                        ),
                        child: const Icon(
                          Icons.verified_user_rounded,
                          color: Color(0xFF5EEAD4),
                          size: 24,
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Persetujuan & Kebijakan Privasi',
                              style: _pj(18, FontWeight.w800, const Color(0xFF0F172A)),
                            ),
                            Text(
                              'Versi Ketentuan ${LegalConsentService.currentPolicyVersion} • PRIMA Humas Polinela',
                              style: _pj(12, FontWeight.w500, const Color(0xFF64748B)),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  if (widget.isPolicyUpdate)
                    Container(
                      margin: const EdgeInsets.only(bottom: 14),
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: const Color(0xFFE0F2FE),
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: const Color(0xFFBAE6FD)),
                      ),
                      child: Row(
                        children: [
                          const Icon(Icons.info_outline_rounded,
                              color: Color(0xFF0369A1), size: 18),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Text(
                              'Terdapat pembaruan ketentuan penggunaan & privasi. Mohon tinjau kembali sebelum melanjutkan.',
                              style: _pj(12, FontWeight.w600, const Color(0xFF0369A1),
                                  height: 1.4),
                            ),
                          ),
                        ],
                      ),
                    ),
                  _PolicyCard(
                    icon: Icons.gavel_rounded,
                    title: 'Dasar Hukum (UU PDP No. 27 Tahun 2022)',
                    body:
                        'Sesuai Undang-Undang Perlindungan Data Pribadi (UU PDP Pasal 20), aplikasi PRIMA Humas Politeknik Negeri Lampung memerlukan persetujuan Anda sebelum memproses data akun, dokumentasi kegiatan, dan koordinat lokasi selama penugasan kehumasan.',
                  ),
                  const SizedBox(height: 12),
                  _PolicyCard(
                    icon: Icons.description_outlined,
                    title: 'Ketentuan Penggunaan & Kebijakan Privasi',
                    body:
                        '1. Data lokasi GPS hanya dipakai untuk validasi presensi lapangan dan koordinasi tim selama jam penugasan.\n'
                        '2. Data foto presensi & arsip dokumen kegiatan disimpan pada server resmi unit Humas Polinela.\n'
                        '3. Data tidak diperjualbelikan atau dibagikan kepada pihak ketiga di luar kebutuhan operasional Humas Polinela.',
                  ),
                  const SizedBox(height: 12),
                  Container(
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(color: const Color(0xFFE2E8F0)),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Izin Perangkat Android',
                          style: _pj(14, FontWeight.w700, const Color(0xFF0F172A)),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          'Status izin mengikuti pengaturan Android Anda dan dapat diubah kapan saja di Pengaturan HP.',
                          style: _pj(12, FontWeight.w400, const Color(0xFF64748B),
                              height: 1.4),
                        ),
                        const SizedBox(height: 12),
                        _PermissionStatusRow(
                          icon: Icons.location_on_outlined,
                          title: 'Akses Lokasi GPS',
                          subtitle: 'Presensi kegiatan & pantau lokasi tim',
                          granted: _hasLocationGranted,
                          onRequest: _hasLocationGranted ? null : _requestLocationOnly,
                        ),
                        const Divider(height: 20, color: Color(0xFFF1F5F9)),
                        _PermissionStatusRow(
                          icon: Icons.notifications_active_outlined,
                          title: 'Notifikasi Penugasan',
                          subtitle: 'Peringatan tugas baru meski aplikasi ditutup',
                          granted: true,
                          statusTextOverride: 'Diminta saat lanjut',
                          onRequest: null,
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            Container(
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 20),
              decoration: const BoxDecoration(
                color: Colors.white,
                border: Border(top: BorderSide(color: Color(0xFFE2E8F0))),
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  InkWell(
                    onTap: _isSubmitting
                        ? null
                        : () => setState(() => _agreed = !_agreed),
                    borderRadius: BorderRadius.circular(10),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 4),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          SizedBox(
                            width: 24,
                            height: 24,
                            child: Checkbox(
                              value: _agreed,
                              onChanged: _isSubmitting
                                  ? null
                                  : (val) => setState(() => _agreed = val ?? false),
                              activeColor: AppColors.brand600,
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(6),
                              ),
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Text(
                              'Saya telah membaca dan menyetujui Ketentuan Penggunaan, Kebijakan Privasi, serta ketentuan UU PDP di atas.',
                              style: _pj(12.5, FontWeight.w500, const Color(0xFF334155),
                                  height: 1.4),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 14),
                  SizedBox(
                    width: double.infinity,
                    height: 50,
                    child: ElevatedButton(
                      onPressed: (_agreed && !_isSubmitting) ? _handleContinue : null,
                      style: ElevatedButton.styleFrom(
                        backgroundColor: AppColors.brand600,
                        disabledBackgroundColor: const Color(0xFFCBD5E1),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(14),
                        ),
                        elevation: 0,
                      ),
                      child: _isSubmitting
                          ? const SizedBox(
                              width: 20,
                              height: 20,
                              child: CircularProgressIndicator(
                                strokeWidth: 2.2,
                                color: Colors.white,
                              ),
                            )
                          : Text(
                              'Setuju & Lanjutkan',
                              style: _pj(14.5, FontWeight.w700, Colors.white),
                            ),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _PolicyCard extends StatelessWidget {
  const _PolicyCard({
    required this.icon,
    required this.title,
    required this.body,
  });

  final IconData icon;
  final String title;
  final String body;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(icon, size: 18, color: AppColors.brand600),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  title,
                  style: GoogleFonts.plusJakartaSans(
                    fontSize: 13.5,
                    fontWeight: FontWeight.w700,
                    color: const Color(0xFF0F172A),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Text(
            body,
            style: GoogleFonts.plusJakartaSans(
              fontSize: 12.5,
              fontWeight: FontWeight.w400,
              color: const Color(0xFF475569),
              height: 1.5,
            ),
          ),
        ],
      ),
    );
  }
}

class _PermissionStatusRow extends StatelessWidget {
  const _PermissionStatusRow({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.granted,
    this.statusTextOverride,
    this.onRequest,
  });

  final IconData icon;
  final String title;
  final String subtitle;
  final bool granted;
  final String? statusTextOverride;
  final VoidCallback? onRequest;

  @override
  Widget build(BuildContext context) {
    final badgeText = statusTextOverride ?? (granted ? 'Diizinkan' : 'Belum Diizinkan');
    final badgeBg = granted ? const Color(0xFFDCFCE7) : const Color(0xFFFEF3C7);
    final badgeColor = granted ? const Color(0xFF15803D) : const Color(0xFFB45309);

    return Row(
      children: [
        Container(
          width: 36,
          height: 36,
          decoration: BoxDecoration(
            color: const Color(0xFFF1F5F9),
            borderRadius: BorderRadius.circular(10),
          ),
          child: Icon(icon, size: 18, color: const Color(0xFF0F172A)),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: GoogleFonts.plusJakartaSans(
                  fontSize: 13,
                  fontWeight: FontWeight.w700,
                  color: const Color(0xFF0F172A),
                ),
              ),
              Text(
                subtitle,
                style: GoogleFonts.plusJakartaSans(
                  fontSize: 11.5,
                  color: const Color(0xFF64748B),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(width: 8),
        if (onRequest != null)
          TextButton(
            onPressed: onRequest,
            child: Text(
              'Izinkan',
              style: GoogleFonts.plusJakartaSans(
                fontSize: 12,
                fontWeight: FontWeight.w700,
                color: AppColors.brand600,
              ),
            ),
          )
        else
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
            decoration: BoxDecoration(
              color: badgeBg,
              borderRadius: BorderRadius.circular(999),
            ),
            child: Text(
              badgeText,
              style: GoogleFonts.plusJakartaSans(
                fontSize: 10.5,
                fontWeight: FontWeight.w700,
                color: badgeColor,
              ),
            ),
          ),
      ],
    );
  }
}
