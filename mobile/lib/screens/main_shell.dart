import 'dart:async';

import 'package:flutter/material.dart';
import 'package:poli_humas/config/api_config.dart';
import 'package:poli_humas/providers/app_data_provider.dart';
import 'package:poli_humas/services/api_service.dart';
import 'package:poli_humas/services/app_navigation_service.dart';
import 'package:poli_humas/services/app_settings_service.dart';
import 'package:poli_humas/services/auth_service.dart';
import 'package:poli_humas/services/fcm_service.dart';
import 'package:poli_humas/services/legal_consent_service.dart';
import 'package:poli_humas/services/live_location_sync_service.dart';
import 'package:poli_humas/services/realtime_sync_service.dart';
import 'package:poli_humas/services/user_profile_service.dart';
import 'package:poli_humas/screens/activities/activities_list_screen.dart';
import 'package:poli_humas/screens/activities/activity_detail_screen.dart';
import 'package:poli_humas/screens/activities/activity_history_detail_screen.dart';
import 'package:poli_humas/screens/activities/activity_history_screen.dart';
import 'package:poli_humas/screens/content/content_plan_detail_screen.dart';
import 'package:poli_humas/screens/content/content_plan_screen.dart';
import 'package:poli_humas/screens/home_screen.dart';
import 'package:poli_humas/screens/live_location_screen.dart';
import 'package:poli_humas/screens/notifications_screen.dart';
import 'package:poli_humas/screens/profile_screen.dart';
import 'package:poli_humas/theme/app_colors.dart';
import 'package:poli_humas/utils/app_navigator.dart';
import 'package:poli_humas/widgets/common_widgets.dart';
import 'package:provider/provider.dart';

class MainShell extends StatefulWidget {
  const MainShell({super.key, this.initialIndex = 0});

  final int initialIndex;

  @override
  State<MainShell> createState() => _MainShellState();
}

class _MainShellState extends State<MainShell> with WidgetsBindingObserver {
  late int _currentIndex;
  AppDataProvider? _appData;
  Timer? _sessionTouchTimer;

  @override
  void initState() {
    super.initState();
    _currentIndex = widget.initialIndex;
    WidgetsBinding.instance.addObserver(this);
    AppNavigationService.instance.goHome = () => switchTab(0);
    AppNavigationService.instance.goNotifications = () {
      if (!mounted) return;
      pushSmooth(context, const NotificationsScreen());
    };
    AppNavigationService.instance.openNotificationPayload =
        _openFromNotificationPayload;
    final appData = context.read<AppDataProvider>();
    _appData = appData;
    FcmService.instance.bindProvider(appData);
    appData.onNewNotification = (notification) {
      if (!mounted || !AppSettingsService.instance.notificationsEnabled) return;
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(
          SnackBar(
            content: Text(notification.title),
            behavior: SnackBarBehavior.floating,
            action: SnackBarAction(
              label: 'Lihat',
              textColor: Colors.white,
              onPressed: () {
                if (notification.relatedEntityId != null &&
                    notification.relatedEntityType != null) {
                  unawaited(
                    _openFromNotificationPayload({
                      'entity_type': notification.relatedEntityType,
                      'entity_id': notification.relatedEntityId,
                    }),
                  );
                } else {
                  pushSmooth(context, const NotificationsScreen());
                }
              },
            ),
          ),
        );
    };
    RealtimeSyncService.instance.bindProvider(appData);
    RealtimeSyncService.instance.start();
    if (appData.lastFullSyncAt == null &&
        ApiConfig.enabled &&
        AuthService.instance.isLoggedInWithApi) {
      unawaited(appData.refreshAll(simulateNetwork: false));
    }
    if (ApiConfig.enabled && AuthService.instance.isLoggedInWithApi) {
      unawaited(AuthService.instance.refreshSessionIfNeeded());
      unawaited(
        ApiService.instance
            .fetchProfile()
            .then((p) => UserProfileService.instance.syncFromApi(p))
            .catchError((_) {}),
      );
      unawaited(FcmService.instance.syncTokenWithBackend());
    }
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _initLocationConsent();
      FcmService.instance.consumePendingNavigation();
    });
    // Perpanjang masa aktif sesi secara berkala selama aplikasi benar-benar dipakai
    _sessionTouchTimer = Timer.periodic(const Duration(hours: 6), (_) {
      if (AuthService.instance.isLoggedIn) {
        unawaited(AuthService.instance.refreshSessionIfNeeded());
      }
    });
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused ||
        state == AppLifecycleState.detached) {
      RealtimeSyncService.instance.onAppPaused();
    } else if (state == AppLifecycleState.resumed) {
      RealtimeSyncService.instance.onAppResumed();
      if (ApiConfig.enabled && AuthService.instance.isLoggedInWithApi) {
        unawaited(AuthService.instance.refreshSessionIfNeeded());
        unawaited(FcmService.instance.syncTokenWithBackend());
        LiveLocationSyncService.instance.start();
      }
    }
  }

  Future<void> _initLocationConsent() async {
    if (!mounted) return;
    if (!ApiConfig.enabled || !AuthService.instance.isLoggedInWithApi) return;
    if (!AppSettingsService.instance.locationEnabled) return;
    final hasPolicyConsent =
        await LegalConsentService.instance.hasAcceptedCurrentPolicy();
    if (!hasPolicyConsent) return;
    if (await LegalConsentService.instance.hasAndroidLocationPermission()) {
      await LiveLocationSyncService.instance.start();
    }
  }

  Future<void> _openFromNotificationPayload(Map<String, dynamic> payload) async {
    if (!mounted) return;
    final appData = _appData ?? context.read<AppDataProvider>();

    String entityType =
        (payload['entity_type'] ?? payload['relatedEntityType'] ?? '')
            .toString()
            .trim()
            .toLowerCase();
    String entityId =
        (payload['entity_id'] ?? payload['relatedEntityId'] ?? '')
            .toString()
            .trim();

    if (entityType.isEmpty || entityId.isEmpty) {
      final link = (payload['link'] ?? '').toString().trim();
      final actMatch = RegExp(r'^/(?:activities|kegiatan)/(\d+)').firstMatch(link);
      final cpMatch =
          RegExp(r'^/(?:content-plans|content-plan|konten)/(\d+)').firstMatch(link);
      if (actMatch != null) {
        entityType = 'activity';
        entityId = actMatch.group(1)!;
      } else if (cpMatch != null) {
        entityType = 'content_plan';
        entityId = cpMatch.group(1)!;
      } else if (link.startsWith('/schedules') || link.startsWith('/jadwal')) {
        entityType = 'schedule';
      } else if (link.startsWith('/team-locations') || link.startsWith('/live-location')) {
        entityType = 'location';
      } else if (link.startsWith('/activities') || link.startsWith('/kegiatan')) {
        entityType = 'activity_list';
      } else if (link.startsWith('/content-plans') || link.startsWith('/konten')) {
        entityType = 'content_plan_list';
      }
    }

    if (entityType == 'activity' && entityId.isNotEmpty) {
      var activity = appData.activityById(entityId);
      if (activity == null) {
        await appData.refreshAll(simulateNetwork: false);
        if (!mounted) return;
        activity = appData.activityById(entityId);
      }
      activity ??= await ApiService.instance.fetchActivityById(entityId);
      if (activity != null && mounted) {
        final isDone = activity.isHistory ||
            activity.status == 'Selesai' ||
            activity.status == 'Dibatalkan';
        pushSmooth(
          context,
          isDone
              ? ActivityHistoryDetailScreen(activity: activity)
              : ActivityDetailScreen(activity: activity),
        );
        return;
      }
    } else if (entityType == 'content_plan' && entityId.isNotEmpty) {
      var plan = appData.contentPlanById(entityId);
      if (plan == null) {
        await appData.refreshAll(simulateNetwork: false);
        if (!mounted) return;
        plan = appData.contentPlanById(entityId);
      }
      plan ??= await ApiService.instance.fetchContentPlanById(entityId);
      if (plan != null && mounted) {
        pushSmooth(context, ContentPlanDetailScreen(item: plan));
        return;
      }
    } else if (entityType == 'activity_list') {
      switchTab(1);
      return;
    } else if (entityType == 'content_plan_list') {
      switchTab(2);
      return;
    } else if (entityType == 'schedule') {
      switchTab(0);
      return;
    } else if (entityType == 'location') {
      pushSmooth(context, const LiveLocationScreen());
      return;
    }

    if (mounted) {
      pushSmooth(context, const NotificationsScreen());
    }
  }

  @override
  void dispose() {
    _sessionTouchTimer?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    AppNavigationService.instance.goHome = null;
    AppNavigationService.instance.goNotifications = null;
    AppNavigationService.instance.openNotificationPayload = null;
    if (_appData != null) {
      _appData!.onNewNotification = null;
    }
    super.dispose();
  }

  void switchTab(int index) {
    if (_currentIndex != index) {
      setState(() => _currentIndex = index);
      RealtimeSyncService.instance.onTabChanged();
    }
  }

  @override
  Widget build(BuildContext context) {
    final pages = [
      HomeScreen(onNavigate: switchTab),
      const ActivitiesListScreen(),
      const ContentPlanScreen(),
      const ActivityHistoryScreen(isEmbeddedTab: true),
      const ProfileScreen(),
    ];

    return Scaffold(
      extendBody: true,
      backgroundColor: AppColors.background,
      body: IndexedStack(index: _currentIndex, children: pages),
      bottomNavigationBar: Consumer<AppDataProvider>(
        builder: (context, provider, _) => AppBottomNav(
          currentIndex: _currentIndex,
          onTap: switchTab,
          unreadCount: provider.unreadNotificationCount,
        ),
      ),
    );
  }
}