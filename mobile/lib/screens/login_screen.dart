import 'package:flutter/material.dart';
import 'package:poli_humas/config/api_config.dart';
import 'package:poli_humas/providers/app_data_provider.dart';
import 'package:poli_humas/screens/legal_consent_screen.dart';
import 'package:poli_humas/screens/main_shell.dart';
import 'package:poli_humas/services/auth_service.dart';
import 'package:poli_humas/services/legal_consent_service.dart';
import 'package:poli_humas/services/session_diagnostics.dart';
import 'package:poli_humas/theme/app_colors.dart';
import 'package:poli_humas/utils/translation_helper.dart';
import 'package:poli_humas/widgets/logo_painter.dart';
import 'package:provider/provider.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> with TickerProviderStateMixin {
  final _usernameController = TextEditingController();
  final _passwordController = TextEditingController();
  bool _obscurePassword = true;
  bool _ingatSaya = false;
  bool _isLoading = false;

  // Staggered Animations
  late AnimationController _staggeredController;
  late Animation<double> _titleAnim;
  late Animation<double> _usernameAnim;
  late Animation<double> _passwordAnim;
  late Animation<double> _actionsAnim;
  late Animation<double> _buttonAnim;

  @override
  void initState() {
    super.initState();

    _staggeredController = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1000),
    );

    // Masing-masing delay sekitar 120 ms (dengan total durasi 1000 ms)
    _titleAnim = CurvedAnimation(
      parent: _staggeredController,
      curve: const Interval(0.0, 0.5, curve: Curves.easeOutCubic),
    );
    _usernameAnim = CurvedAnimation(
      parent: _staggeredController,
      curve: const Interval(0.12, 0.62, curve: Curves.easeOutCubic),
    );
    _passwordAnim = CurvedAnimation(
      parent: _staggeredController,
      curve: const Interval(0.24, 0.74, curve: Curves.easeOutCubic),
    );
    _actionsAnim = CurvedAnimation(
      parent: _staggeredController,
      curve: const Interval(0.36, 0.86, curve: Curves.easeOutCubic),
    );
    _buttonAnim = CurvedAnimation(
      parent: _staggeredController,
      curve: const Interval(0.48, 0.98, curve: Curves.easeOutCubic),
    );

    // Mulai animasi staggered setelah transisi layar selesai
    Future.delayed(const Duration(milliseconds: 250), () {
      if (mounted) _staggeredController.forward();
    });

    _loadRememberedCredentials();
  }

  Future<void> _loadRememberedCredentials() async {
    final remembered = await AuthService.instance.getRememberedCredentials();
    if (!mounted) return;
    if (remembered.rememberMe) {
      setState(() {
        _ingatSaya = true;
        if (_usernameController.text.isEmpty && remembered.username.isNotEmpty) {
          _usernameController.text = remembered.username;
        }
      });
    }
  }

  @override
  void dispose() {
    _usernameController.dispose();
    _passwordController.dispose();
    _staggeredController.dispose();
    super.dispose();
  }

  Future<void> _login() async {
    if (_usernameController.text.trim().isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Username wajib diisi.')),
      );
      return;
    }

    setState(() => _isLoading = true);

    try {
      if (ApiConfig.enabled) {
        final error = await AuthService.instance.loginRemote(
          username: _usernameController.text.trim(),
          password: _passwordController.text,
        );
        if (error != null) {
          if (!mounted) return;
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(error), backgroundColor: AppColors.danger),
          );
          return;
        }
        if (!mounted) return;
        await context.read<AppDataProvider>().refreshAll(simulateNetwork: false);
      } else if (!AuthService.instance.verifyPassword(_passwordController.text)) {
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Password tidak sesuai.'),
            backgroundColor: AppColors.danger,
          ),
        );
        return;
      }

      await AuthService.instance.saveRememberedCredentials(
        rememberMe: _ingatSaya,
        username: _usernameController.text.trim(),
      );
      await AuthService.instance.setLoggedIn(true);

      final hasPolicyConsent =
          await LegalConsentService.instance.hasAcceptedCurrentPolicy();
      final isPolicyUpdate =
          await LegalConsentService.instance.isPolicyUpdateRequired();

      if (!mounted) return;
      Navigator.of(context).pushReplacement(
        MaterialPageRoute(
          builder: (_) => hasPolicyConsent
              ? const MainShell()
              : LegalConsentScreen(isPolicyUpdate: isPolicyUpdate),
        ),
      );
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  Future<void> _showDiagnostics() async {
    final dump = await SessionDiagnostics.dump();
    if (!mounted) return;
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.7,
        maxChildSize: 0.95,
        builder: (_, controller) => ListView(
          controller: controller,
          padding: const EdgeInsets.all(16),
          children: [
            const Text(
              'Diagnostik Sesi',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 12),
            SelectableText(
              dump,
              style: const TextStyle(fontSize: 11, fontFamily: 'monospace', height: 1.5),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    const bgColor = Colors.white;

    return Scaffold(
      backgroundColor: bgColor,
      body: Stack(
        fit: StackFit.expand,
        children: [
          Positioned(
            top: -200,
            left: -200,
            child: _buildGlowCircle(),
          ),
          Positioned(
            top: -200,
            right: -200,
            child: _buildGlowCircle(),
          ),
          Positioned(
            bottom: -200,
            left: -200,
            child: _buildGlowCircle(),
          ),
          Positioned(
            bottom: -200,
            right: -200,
            child: _buildGlowCircle(),
          ),

          Positioned(
            top: 4,
            right: 4,
            child: IconButton(
              tooltip: 'Diagnostik sesi',
              icon: const Icon(Icons.bug_report_outlined, size: 20, color: AppColors.slate400),
              onPressed: _showDiagnostics,
            ),
          ),

          // 2. Main Scrollable Content
          SafeArea(
            child: Center(
              child: SingleChildScrollView(
                physics: const ClampingScrollPhysics(),
                padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 24),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    const SizedBox(height: 20),

                    // Logo dengan Hero (Berpindah dari Splash)
                    const Hero(
                      tag: 'app_logo',
                      flightShuttleBuilder: _flightShuttleBuilder,
                      child: HumasLogoVector(
                        size: 100,
                        showShadow: false,
                      ),
                    ),
                    const SizedBox(height: 24),

                    // Staggered Judul
                    _buildStaggeredItem(
                      animation: _titleAnim,
                      child: Column(
                        children: [
                          Text(
                            T.t('login_title'),
                            style: const TextStyle(
                              fontSize: 26,
                              fontWeight: FontWeight.w900,
                              color: Color(0xFF1F2937),
                              letterSpacing: -0.5,
                            ),
                          ),
                          const SizedBox(height: 6),
                          Text(
                            T.t('login_subtitle'),
                            style: const TextStyle(
                              fontSize: 14,
                              color: Color(0xFF6B7280),
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 32),

                    // Card Login Container (Fade, Slide Up, Scale sedikit)
                    Container(
                      padding: const EdgeInsets.all(24),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(24),
                        boxShadow: [
                          BoxShadow(
                            color: Colors.black.withValues(alpha: 0.05),
                            blurRadius: 40,
                            offset: const Offset(0, 12),
                          ),
                        ],
                        border: Border.all(
                          color: const Color(0xFFF3F4F6),
                        ),
                      ),
                      child: Column(
                        children: [
                          // Field Username Staggered
                          _buildStaggeredItem(
                            animation: _usernameAnim,
                            child: TextField(
                              controller: _usernameController,
                              enabled: !_isLoading,
                              textInputAction: TextInputAction.next,
                              style: const TextStyle(color: Colors.black87),
                              decoration: InputDecoration(
                                labelText: T.t('username'),
                                labelStyle: const TextStyle(color: Color(0xFF6B7280)),
                                prefixIcon: const Icon(Icons.person, color: AppColors.brand600),
                                border: OutlineInputBorder(
                                  borderRadius: BorderRadius.circular(16),
                                  borderSide: const BorderSide(color: Colors.black12),
                                ),
                                enabledBorder: OutlineInputBorder(
                                  borderRadius: BorderRadius.circular(16),
                                  borderSide: const BorderSide(color: Color(0xFFE5E7EB)),
                                ),
                                focusedBorder: OutlineInputBorder(
                                  borderRadius: BorderRadius.circular(16),
                                  borderSide: const BorderSide(color: AppColors.brand600, width: 1.5),
                                ),
                                filled: true,
                                fillColor: const Color(0xFFF9FAFB),
                              ),
                            ),
                          ),
                          const SizedBox(height: 18),

                          // Field Password Staggered
                          _buildStaggeredItem(
                            animation: _passwordAnim,
                            child: TextField(
                              controller: _passwordController,
                              enabled: !_isLoading,
                              obscureText: _obscurePassword,
                              textInputAction: TextInputAction.done,
                              onSubmitted: (_) {
                                if (!_isLoading) _login();
                              },
                              style: const TextStyle(color: Colors.black87),
                              decoration: InputDecoration(
                                labelText: T.t('password'),
                                labelStyle: const TextStyle(color: Color(0xFF6B7280)),
                                prefixIcon: const Icon(Icons.lock, color: AppColors.brand600),
                                suffixIcon: IconButton(
                                  icon: Icon(
                                    _obscurePassword ? Icons.visibility_off_rounded : Icons.visibility_rounded,
                                    color: AppColors.brand600,
                                  ),
                                  onPressed: () => setState(() => _obscurePassword = !_obscurePassword),
                                ),
                                border: OutlineInputBorder(
                                  borderRadius: BorderRadius.circular(16),
                                  borderSide: const BorderSide(color: Colors.black12),
                                ),
                                enabledBorder: OutlineInputBorder(
                                  borderRadius: BorderRadius.circular(16),
                                  borderSide: const BorderSide(color: Color(0xFFE5E7EB)),
                                ),
                                focusedBorder: OutlineInputBorder(
                                  borderRadius: BorderRadius.circular(16),
                                  borderSide: const BorderSide(color: AppColors.brand600, width: 1.5),
                                ),
                                filled: true,
                                fillColor: const Color(0xFFF9FAFB),
                              ),
                            ),
                          ),
                          const SizedBox(height: 12),

                          // Row Actions (Remember Me) Staggered
                          _buildStaggeredItem(
                            animation: _actionsAnim,
                            child: Align(
                              alignment: Alignment.centerLeft,
                              child: InkWell(
                                onTap: _isLoading
                                    ? null
                                    : () => setState(() => _ingatSaya = !_ingatSaya),
                                borderRadius: BorderRadius.circular(8),
                                child: Padding(
                                  padding: const EdgeInsets.symmetric(vertical: 2),
                                  child: Row(
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      SizedBox(
                                        width: 24,
                                        height: 24,
                                        child: Checkbox(
                                          value: _ingatSaya,
                                          onChanged: _isLoading
                                              ? null
                                              : (val) => setState(() => _ingatSaya = val ?? false),
                                          activeColor: AppColors.brand600,
                                          shape: RoundedRectangleBorder(
                                            borderRadius: BorderRadius.circular(6),
                                          ),
                                        ),
                                      ),
                                      const SizedBox(width: 8),
                                      Text(
                                        T.t('remember_me'),
                                        style: const TextStyle(
                                          fontSize: 13,
                                          color: Color(0xFF4B5563),
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(height: 28),

                          // Button Login Staggered
                          _buildStaggeredItem(
                            animation: _buttonAnim,
                            child: SizedBox(
                              width: double.infinity,
                              height: 52,
                              child: ElevatedButton(
                                onPressed: _isLoading ? null : _login,
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: AppColors.brand600,
                                  elevation: 0,
                                  shape: const StadiumBorder(),
                                ),
                                child: _isLoading
                                    ? const SizedBox(
                                        width: 22,
                                        height: 22,
                                        child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                                      )
                                    : Text(
                                        T.t('sign_in'),
                                        style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: Colors.white),
                                      ),
                               ),
                            ),
                          ),
                        ],
                      ),
                    ),


                    const SizedBox(height: 20),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildGlowCircle() {
    return Container(
      width: 400,
      height: 400,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        gradient: RadialGradient(
          colors: [
            AppColors.brand600.withValues(alpha: 0.15),
            AppColors.brand600.withValues(alpha: 0.0),
          ],
        ),
      ),
    );
  }

  // Builder untuk menerapkan staggered animation (Fade, Slide Up, Scale)
  Widget _buildStaggeredItem({
    required Animation<double> animation,
    required Widget child,
  }) {
    return AnimatedBuilder(
      animation: animation,
      builder: (context, child) {
        final opacity = animation.value;
        // Transform translate Y
        final slideY = (1.0 - animation.value) * 24.0;
        // Transform scale
        final scale = 0.96 + (animation.value * 0.04);

        return Opacity(
          opacity: opacity,
          child: Transform.translate(
            offset: Offset(0.0, slideY),
            child: Transform.scale(
              scale: scale,
              child: child,
            ),
          ),
        );
      },
      child: child,
    );
  }
}

// Handler khusus untuk menjaga Hero transition tidak patah / tetap tajam saat transisi
Widget _flightShuttleBuilder(
  BuildContext flightContext,
  Animation<double> animation,
  HeroFlightDirection flightDirection,
  BuildContext fromHeroContext,
  BuildContext toHeroContext,
) {
  return AnimatedBuilder(
    animation: animation,
    builder: (context, child) {
      return const HumasLogoVector(
        size: 100,
        showShadow: false, // Hilangkan shadow selama penerbangan agar performa optimal
      );
    },
  );
}