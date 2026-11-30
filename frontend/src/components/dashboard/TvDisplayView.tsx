'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import {
  Maximize2,
  RefreshCw,
  Play,
  Pause,
  Calendar,
  MapPin,
  ArrowLeft,
  AlertCircle,
  Sparkles,
  Image as ImageIcon,
  Clock,
  Radio,
  LocateFixed,
  ZoomIn,
  ZoomOut,
  X,
  ExternalLink,
  Moon,
  Sun,
  BarChart3,
  TrendingUp,
  FileText,
  Users,
  Package,
  CheckCircle2,
} from 'lucide-react';
import {
  dashboardService,
  activityService,
  scheduleService,
  contentService,
  locationService,
} from '@/services';
import { getStoredUser, clearUserSession } from '@/utils/session';
import { LocationData } from '@/types';
import { contentPlanToItem, isValidImageSrc } from '@/utils/api-helpers';
import { PlatformLabel } from '@/components/common';
import { toast } from 'sonner';

const CampusMap = dynamic(() => import('@/components/common/CampusMap'), {
  ssr: false,
  loading: () => <div className="w-full h-full bg-slate-100 animate-pulse rounded-xl" />,
});

const DashboardMonthlyChart = dynamic(
  () => import('@/components/dashboard/DashboardMonthlyChart'),
  { ssr: false, loading: () => <div className="h-40 w-full bg-slate-100/60 rounded-xl animate-pulse" /> }
);
const DashboardAgendaMonthlyChart = dynamic(
  () => import('@/components/dashboard/DashboardAgendaCharts').then((m) => m.DashboardAgendaMonthlyChart),
  { ssr: false, loading: () => <div className="h-40 w-full bg-slate-100/60 rounded-xl animate-pulse" /> }
);
const DashboardServiceFreqChart = dynamic(
  () => import('@/components/dashboard/DashboardAgendaCharts').then((m) => m.DashboardServiceFreqChart),
  { ssr: false, loading: () => <div className="h-44 w-full bg-slate-100/60 rounded-xl animate-pulse" /> }
);

const POLINELA_CAMPUS_CENTER: [number, number] = [105.2345, -5.3585];
const TV_THEME_STORAGE_KEY = 'prima_tv_dark_mode';

const AVATAR_COLORS = [
  { bg: '#003D58', text: '#FFFFFF' },
  { bg: '#0F766E', text: '#FFFFFF' },
  { bg: '#0284C7', text: '#FFFFFF' },
  { bg: '#059669', text: '#FFFFFF' },
  { bg: '#475569', text: '#FFFFFF' },
  { bg: '#0891B2', text: '#FFFFFF' },
];

const MONTH_SHORT_ID = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MEI',
  'JUN',
  'JUL',
  'AGU',
  'SEP',
  'OKT',
  'NOV',
  'DES',
];

function getInitials(name?: string) {
  if (!name) return '?';
  const parts = name.trim().split(' ');
  return parts.length === 1
    ? parts[0][0].toUpperCase()
    : (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function getAvatarColor(idx: number) {
  return AVATAR_COLORS[idx % AVATAR_COLORS.length];
}

function formatRegularTime(date: Date) {
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function formatHourMinWIB(date: Date) {
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatFullDateID(date: Date) {
  return date.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function toLocalDateKey(value: string | Date): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getTvStatusPill(status?: string, isDark = false) {
  switch (status) {
    case 'SEDANG_BERLANGSUNG':
      return {
        label: 'Berlangsung',
        cls: isDark ? 'bg-[#0F766E] text-white' : 'bg-[#C0FFEA] text-[#0F766E]',
      };
    case 'SELESAI':
      return {
        label: 'Selesai',
        cls: isDark
          ? 'bg-[#065F46] text-emerald-100'
          : 'bg-emerald-100 text-emerald-800',
      };
    case 'MENUNGGU_PERSETUJUAN_AKHIR':
    case 'MENUNGGU_VERIFIKASI':
      return {
        label: 'Menunggu Persetujuan',
        cls: isDark
          ? 'bg-[#78350F] text-amber-100'
          : 'bg-amber-100 text-amber-800',
      };
    case 'DITUGASKAN':
    case 'DISETUJUI':
    case 'AKAN_DATANG':
    default:
      return {
        label: 'Terjadwal',
        cls: isDark
          ? 'bg-[#1E3A8A] text-blue-100'
          : 'bg-[#E0E7FF] text-[#4338CA]',
      };
  }
}

function extractPetugasNames(act: any): string {
  const names: string[] = [];
  if (act?.pic?.fullName) {
    names.push(act.pic.fullName);
  }
  if (Array.isArray(act?.members)) {
    act.members.forEach((m: any) => {
      const n = m?.user?.fullName || m?.fullName;
      if (n && !names.includes(n)) {
        names.push(n);
      }
    });
  }
  if (names.length === 0) return '-';
  return names
    .map((full) => full.trim().split(/\s+/)[0] || full)
    .join(', ');
}

function extractTaskTags(category?: string): string[] {
  if (!category || !category.trim()) return ['Liputan'];
  const parts = category
    .split(/[,/&]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts.slice(0, 3) : [category.trim()];
}

/**
 * Auto vertical ping-pong scroll (bergerak naik-turun otomatis)
 * ketika konten melebihi tinggi panel (banyak kegiatan / jadwal piket).
 */
function useAutoPingPongScroll<T extends HTMLElement>(
  enabled: boolean,
  itemCount: number,
  speedPxPerSec = 26,
  dwellMs = 1800
) {
  const containerRef = useRef<T | null>(null);
  const stateRef = useRef<{
    pos: number;
    dir: 1 | -1;
    dwellUntil: number;
    hovered: boolean;
  }>({
    pos: 0,
    dir: 1,
    dwellUntil: 0,
    hovered: false,
  });

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !enabled || itemCount === 0) return;

    const onMouseEnter = () => {
      stateRef.current.hovered = true;
    };
    const onMouseLeave = () => {
      stateRef.current.hovered = false;
      stateRef.current.pos = el.scrollTop;
    };

    el.addEventListener('mouseenter', onMouseEnter);
    el.addEventListener('mouseleave', onMouseLeave);

    let rafId = 0;
    let lastTime = performance.now();
    if (stateRef.current.pos === 0 && stateRef.current.dwellUntil === 0) {
      stateRef.current.dwellUntil = lastTime + dwellMs;
    }

    const tick = (now: number) => {
      const dt = Math.min(0.06, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;

      const target = containerRef.current;
      if (target) {
        const maxScroll = target.scrollHeight - target.clientHeight;
        if (maxScroll <= 2) {
          if (stateRef.current.pos !== 0) {
            stateRef.current.pos = 0;
            stateRef.current.dir = 1;
            target.scrollTop = 0;
          }
        } else if (!stateRef.current.hovered && now >= stateRef.current.dwellUntil) {
          let nextPos = stateRef.current.pos + stateRef.current.dir * speedPxPerSec * dt;
          if (nextPos >= maxScroll) {
            nextPos = maxScroll;
            stateRef.current.dir = -1;
            stateRef.current.dwellUntil = now + dwellMs;
          } else if (nextPos <= 0) {
            nextPos = 0;
            stateRef.current.dir = 1;
            stateRef.current.dwellUntil = now + dwellMs;
          }
          stateRef.current.pos = nextPos;
          target.scrollTop = nextPos;
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      el.removeEventListener('mouseenter', onMouseEnter);
      el.removeEventListener('mouseleave', onMouseLeave);
    };
  }, [enabled, itemCount, speedPxPerSec, dwellMs]);

  return containerRef;
}

export interface TvDisplayViewProps {
  onBack?: () => void;
}

export default function TvDisplayView({ onBack }: TvDisplayViewProps) {
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);
  const [isDark, setIsDark] = useState<boolean>(false);

  const [activities, setActivities] = useState<any[]>([]);
  const [contentPlans, setContentPlans] = useState<any[]>([]);
  const [socialFeeds, setSocialFeeds] = useState<{
    youtube: any[];
    tiktok: any[];
    instagram: any[];
  }>({ youtube: [], tiktok: [], instagram: [] });
  const [dutySchedules, setDutySchedules] = useState<any[]>([]);
  const [locations, setLocations] = useState<LocationData[]>([]);
  const [dashboardSummary, setDashboardSummary] = useState<any>(null);
  const [activeSlide, setActiveSlide] = useState<0 | 1>(0);
  const SLIDE_INTERVAL_SEC = 20;
  const touchStartYRef = useRef<number | null>(null);
  const wheelCooldownRef = useRef<number>(0);
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date());

  // Map Controls & Modal
  const [mapCenter, setMapCenter] = useState<[number, number]>(POLINELA_CAMPUS_CENTER);
  const [mapZoom, setMapZoom] = useState<number>(16);
  const [recenterTrigger, setRecenterTrigger] = useState<number>(0);
  const [zoomInTrigger, setZoomInTrigger] = useState<number>(0);
  const [zoomOutTrigger, setZoomOutTrigger] = useState<number>(0);
  const [showPersonnelModal, setShowPersonnelModal] = useState<boolean>(false);

  // Time & Clock State
  const [mounted, setMounted] = useState(false);
  const [currentTime, setCurrentTime] = useState<Date>(new Date());

  // UI & Auto-refresh Controls
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [autoRefreshInterval] = useState<number>(30);
  const [countdown, setCountdown] = useState<number>(30);
  const [isPaused, setIsPaused] = useState<boolean>(false);

  // Splash Screen States
  const [splashVisible, setSplashVisible] = useState<boolean>(true);
  const [splashRendered, setSplashRendered] = useState<boolean>(true);

  // Restore saved TV theme preference
  useEffect(() => {
    try {
      const saved = localStorage.getItem(TV_THEME_STORAGE_KEY);
      if (saved === '1') setIsDark(true);
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleDarkMode = useCallback(() => {
    setIsDark((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(TV_THEME_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const loadData = useCallback(
    async (isSilent = false) => {
      if (!isSilent) setRefreshing(true);
      try {
        const [sumRes, locRes, actRes, contentActiveRes, contentHistRes, schedRes, socialRes] =
          await Promise.allSettled([
            dashboardService.summary(),
            locationService.getAll(),
            activityService.getAll({ page: 1, pageSize: 100 }),
            contentService.getAll({ page: 1, pageSize: 20 }),
            contentService.getHistory({ page: 1, pageSize: 20 }),
            scheduleService.getAll(),
            fetch('/api/social-feeds').then((r) => (r.ok ? r.json() : null)),
          ]);

        if (socialRes.status === 'fulfilled' && socialRes.value) {
          setSocialFeeds({
            youtube: Array.isArray(socialRes.value.youtube) ? socialRes.value.youtube : [],
            tiktok: Array.isArray(socialRes.value.tiktok) ? socialRes.value.tiktok : [],
            instagram: Array.isArray(socialRes.value.instagram) ? socialRes.value.instagram : [],
          });
        }

        if (sumRes.status === 'fulfilled') {
          setDashboardSummary(sumRes.value);
          setError(false);
        }

        if (locRes.status === 'fulfilled' && Array.isArray(locRes.value)) {
          setLocations(locRes.value.filter((l: any) => l.user?.role === 'USER'));
        }

        if (actRes.status === 'fulfilled') {
          const raw = actRes.value as any;
          const list = Array.isArray(raw)
            ? raw
            : Array.isArray(raw?.items)
              ? raw.items
              : Array.isArray(raw?.data)
                ? raw.data
                : [];
          const validActivities = list.filter(
            (a: any) => !['DIBATALKAN', 'DITOLAK'].includes(a.status)
          );
          setActivities(validActivities);
        }

        const mergedContents: any[] = [];
        if (contentActiveRes.status === 'fulfilled') {
          const items = (contentActiveRes.value as any)?.items ?? [];
          mergedContents.push(...items);
        }
        if (contentHistRes.status === 'fulfilled') {
          const items = (contentHistRes.value as any)?.items ?? [];
          mergedContents.push(...items);
        }
        if (mergedContents.length > 0) {
          const seen = new Set<number>();
          const unique = mergedContents
            .filter((c) => {
              if (!c?.id || seen.has(c.id) || c.status === 'DIBATALKAN') return false;
              seen.add(c.id);
              return true;
            })
            .map((p) => contentPlanToItem(p));

          unique.sort((a: any, b: any) => {
            const score = (it: any) => {
              let s = 0;
              if (it.status === 'PUBLISHED' || it.status === 'SELESAI') s += 40;
              else if (it.status === 'DISETUJUI') s += 30;
              else if (it.status === 'MENUNGGU_PERSETUJUAN_KEPALA_HUMAS') s += 20;
              if (isValidImageSrc(it.mediaUrl)) s += 15;
              return s;
            };
            const diff = score(b) - score(a);
            if (diff !== 0) return diff;
            return (b.id || 0) - (a.id || 0);
          });
          setContentPlans(unique);
        }

        if (schedRes.status === 'fulfilled') {
          const schedList = (schedRes.value as any)?.data ?? schedRes.value;
          if (Array.isArray(schedList)) {
            setDutySchedules(schedList);
          }
        } else if (sumRes.status === 'fulfilled') {
          const sumData = sumRes.value;
          if (Array.isArray(sumData?.todaySchedules)) {
            setDutySchedules(sumData.todaySchedules);
          }
        }

        setLastUpdated(new Date());
      } catch {
        if (!isSilent) {
          setError(true);
          toast.error('Gagal memperbarui data TV Display');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
        setCountdown(autoRefreshInterval);
      }
    },
    [autoRefreshInterval]
  );

  // Session & Auth Check
  useEffect(() => {
    const user = getStoredUser();
    if (!user) {
      router.replace('/login?redirect=/dashboard/display');
      return;
    }
    if (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN') {
      clearUserSession();
      router.replace('/login?error=unauthorized');
      return;
    }
    loadData(false);
  }, [router, loadData]);

  // Clock Ticker
  useEffect(() => {
    setMounted(true);
    setCurrentTime(new Date());
    const clockInterval = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);
    return () => clearInterval(clockInterval);
  }, []);

  // Auto-refresh Countdown Timer
  useEffect(() => {
    if (isPaused) return;
    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          loadData(true);
          return autoRefreshInterval;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [isPaused, autoRefreshInterval, loadData]);

  // Fullscreen Listener & Sync
  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    handleFsChange();

    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => { });
    }

    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {
        toast.info('Gunakan tombol F11 pada keyboard untuk layar penuh');
      });
    } else {
      document.exitFullscreen().catch(() => { });
    }
  }, []);

  const handleBackToDashboard = useCallback(() => {
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      document.exitFullscreen().catch(() => { });
    }
    if (onBack) {
      onBack();
    } else {
      router.push('/dashboard');
    }
  }, [onBack, router]);

  const handlePrevSlide = useCallback(() => {
    setActiveSlide((prev) => (prev === 0 ? 1 : 0));
  }, []);

  const handleNextSlide = useCallback(() => {
    setActiveSlide((prev) => (prev === 1 ? 0 : 1));
  }, []);

  // Pure auto-slide timer (no nested setState updater so React StrictMode never cancels it)
  useEffect(() => {
    if (isPaused || loading) return;
    const timer = setInterval(() => {
      setActiveSlide((s) => (s === 0 ? 1 : 0));
    }, SLIDE_INTERVAL_SEC * 1000);
    return () => clearInterval(timer);
  }, [isPaused, loading, SLIDE_INTERVAL_SEC]);

  // Keyboard shortcuts: F fullscreen, R refresh, D dark mode, Space pause, ArrowLeft/ArrowRight slide
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'f' || e.key === 'F') {
        toggleFullscreen();
      } else if (e.key === 'r' || e.key === 'R') {
        loadData(false);
      } else if (e.key === 'd' || e.key === 'D') {
        toggleDarkMode();
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        handleNextSlide();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        handlePrevSlide();
      } else if (e.key === ' ') {
        e.preventDefault();
        setIsPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [loadData, toggleFullscreen, toggleDarkMode, handleNextSlide, handlePrevSlide]);

  // Splash Screen Lifecycle
  useEffect(() => {
    if (!loading) {
      const tFade = setTimeout(() => {
        setSplashVisible(false);
        const tUnmount = setTimeout(() => {
          setSplashRendered(false);
        }, 450);
        return () => clearTimeout(tUnmount);
      }, 500);
      return () => clearTimeout(tFade);
    }
  }, [loading]);

  const handleZoomIn = () => setZoomInTrigger((prev) => prev + 1);
  const handleZoomOut = () => setZoomOutTrigger((prev) => prev + 1);
  const handleRecenter = () => {
    setMapCenter([...POLINELA_CAMPUS_CENTER]);
    setMapZoom(16);
    setRecenterTrigger((prev) => prev + 1);
  };

  const onlinePersonnel = useMemo(() => locations.filter((l) => l.isOnline), [locations]);
  const offlinePersonnel = useMemo(() => locations.filter((l) => !l.isOnline), [locations]);

  // Split Activities into: KEGIATAN HARI INI vs KEGIATAN MENDATANG
  const { todayActivities, upcomingActivities } = useMemo(() => {
    const todayKey = toLocalDateKey(currentTime);
    const todayList: any[] = [];
    const upcomingList: any[] = [];

    activities.forEach((act) => {
      const actKey = toLocalDateKey(act.date);
      if (!actKey) return;
      if (actKey === todayKey || act.status === 'SEDANG_BERLANGSUNG') {
        todayList.push(act);
      } else if (actKey > todayKey && act.status !== 'SELESAI') {
        upcomingList.push(act);
      }
    });

    todayList.sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''));
    upcomingList.sort((a, b) => {
      const dCmp = toLocalDateKey(a.date).localeCompare(toLocalDateKey(b.date));
      if (dCmp !== 0) return dCmp;
      return (a.startTime || '').localeCompare(b.startTime || '');
    });

    return { todayActivities: todayList, upcomingActivities: upcomingList };
  }, [activities, currentTime]);

  const activePiketSchedules = useMemo(() => {
    const todayKey = toLocalDateKey(currentTime);
    const list = dutySchedules.filter((s: any) => {
      const sKey = toLocalDateKey(s.date);
      if (!sKey) return false;
      return sKey >= todayKey || s.status === 'SEDANG_BERLANGSUNG';
    });

    list.sort((a: any, b: any) => {
      const dCmp = toLocalDateKey(a.date).localeCompare(toLocalDateKey(b.date));
      if (dCmp !== 0) return dCmp;
      return (a.startTime || '').localeCompare(b.startTime || '');
    });

    return list;
  }, [dutySchedules, currentTime]);

  const todayScrollRef = useAutoPingPongScroll<HTMLDivElement>(
    !isPaused,
    todayActivities.length,
    26,
    1800
  );
  const upcomingScrollRef = useAutoPingPongScroll<HTMLDivElement>(
    !isPaused,
    upcomingActivities.length,
    24,
    1800
  );
  const piketScrollRef = useAutoPingPongScroll<HTMLDivElement>(
    !isPaused,
    activePiketSchedules.length,
    24,
    1800
  );

  const { topSocialCards, featuredSocialCard } = useMemo(() => {
    const mapInternal = (c: any, defaultUrl: string) => ({
      id: `cp-${c.id}`,
      platform: (c.platform || 'INSTAGRAM').toUpperCase(),
      title: c.title,
      caption: c.caption,
      thumbnailUrl: c.mediaUrl || '',
      url: defaultUrl,
      publishedAt: c.deadline,
      metricsLabel: c.picName ? `PIC: ${c.picName}` : '@polinela.official',
      contentType: c.contentType,
    });

    const igFromDb = contentPlans.find(
      (c) => (c.platform || '').toUpperCase() === 'INSTAGRAM' && isValidImageSrc(c.mediaUrl)
    );
    const igCard =
      socialFeeds.instagram[0] && !String(socialFeeds.instagram[0].id).startsWith('ig-mirror-')
        ? socialFeeds.instagram[0]
        : igFromDb
          ? mapInternal(
            igFromDb,
            'https://www.instagram.com/polinela.official?avpt=MWFmZzNmcmx1MzAzaw=='
          )
          : socialFeeds.instagram[0] ||
          (contentPlans[0]
            ? mapInternal(
              contentPlans[0],
              'https://www.instagram.com/polinela.official?avpt=MWFmZzNmcmx1MzAzaw=='
            )
            : null);

    const ttCard =
      socialFeeds.tiktok[0] ||
      (() => {
        const dbTt = contentPlans.find((c) => (c.platform || '').toUpperCase() === 'TIKTOK');
        return dbTt ? mapInternal(dbTt, 'https://www.tiktok.com/@polinela.official') : null;
      })();

    const ytCard =
      socialFeeds.youtube[0] ||
      (() => {
        const dbYt = contentPlans.find((c) => (c.platform || '').toUpperCase() === 'YOUTUBE');
        return dbYt ? mapInternal(dbYt, 'https://www.youtube.com/@polinela.official') : null;
      })();

    return {
      topSocialCards: [igCard, ttCard].filter(Boolean),
      featuredSocialCard: ytCard,
    };
  }, [socialFeeds, contentPlans]);

  // Running Info Ticker Items
  const tickerItems = useMemo(() => {
    const items: string[] = [];
    todayActivities.forEach((act) => {
      const timeStr = act.startTime
        ? `${act.startTime}${act.endTime ? ` - ${act.endTime}` : ''} WIB`
        : 'Hari Ini';
      items.push(
        `Kegiatan Hari Ini (${timeStr}): ${act.title} — Lokasi: ${act.location || 'Kampus Polinela'}`
      );
    });
    upcomingActivities.slice(0, 4).forEach((act) => {
      const d = new Date(act.date);
      const dStr = !Number.isNaN(d.getTime())
        ? `${d.getDate()} ${MONTH_SHORT_ID[d.getMonth()]}`
        : '';
      items.push(`Kegiatan Mendatang (${dStr}): ${act.title} — ${act.location || 'Polinela'}`);
    });
    [...topSocialCards, featuredSocialCard]
      .filter(Boolean)
      .forEach((c: any) => {
        items.push(`${c.platform} @polinela.official: "${c.title}"`);
      });
    if (onlinePersonnel.length > 0) {
      const gpsNames = onlinePersonnel
        .map((l) => l.user?.fullName)
        .filter(Boolean)
        .join(', ');
      if (gpsNames) {
        items.push(`Tim Lapangan Aktif GPS: ${gpsNames}`);
      }
    }
    if (activePiketSchedules.length > 0) {
      const names = activePiketSchedules
        .slice(0, 4)
        .map((s: any) => s.user?.fullName || s.userName)
        .filter(Boolean);
      if (names.length > 0) {
        items.push(`Petugas Piket Humas: ${names.join(', ')}`);
      }
    }
    if (items.length === 0) {
      items.push(
        'Selamat datang di Dashboard Informasi Kehumasan Politeknik Negeri Lampung — Data diperbarui secara otomatis.'
      );
    }
    return items;
  }, [
    todayActivities,
    upcomingActivities,
    topSocialCards,
    featuredSocialCard,
    onlinePersonnel,
    activePiketSchedules,
  ]);

  const formattedClock = mounted ? formatRegularTime(currentTime) : '--:--:--';
  const formattedDate = mounted ? formatFullDateID(currentTime) : 'Memuat tanggal...';
  const formattedLastUpdate = mounted ? formatHourMinWIB(lastUpdated) : '--:--';

  // Theme class tokens (Solid Matte — Tanpa Liquid Glass / Transparansi)
  const panelSurface = isDark
    ? 'bg-[#1E293B] border-slate-700'
    : 'bg-white border-slate-200';
  const panelHeaderCls = isDark
    ? 'bg-[#1E293B] border-slate-700'
    : 'bg-white border-slate-100';
  const panelTitleCls = isDark ? 'text-white' : 'text-[#0F172A]';
  const panelSubCls = isDark ? 'text-slate-400' : 'text-[#64748B]';
  const panelCountBadgeCls = isDark
    ? 'bg-[#0F172A] text-[#38BDF8] border border-slate-700'
    : 'bg-[#C0FFEA] text-[#0F766E]';
  const itemCardCls = isDark
    ? 'border-slate-700 bg-[#0F172A] hover:bg-[#162033] hover:border-slate-600'
    : 'border-slate-200 bg-[#F8FAFC] hover:bg-white hover:border-slate-300';

  return (
    <div
      className={`min-h-screen lg:h-screen lg:overflow-hidden flex flex-col font-['Poppins'] selection:bg-[#0284C7] selection:text-white relative transition-colors duration-200 ${isDark ? 'bg-[#0F172A] text-slate-100' : 'bg-[#F8FAFC] text-slate-800'
        }`}
    >
      {/* Marquee Keyframes */}
      <style>{`
        @keyframes humas-ticker {
          0% { transform: translateX(0%); }
          100% { transform: translateX(-50%); }
        }
        .animate-humas-ticker {
          display: inline-flex;
          white-space: nowrap;
          animation: humas-ticker 42s linear infinite;
        }
        .animate-humas-ticker:hover {
          animation-play-state: paused;
        }
      `}</style>

      {/* ═══════════════════════════════════════════════════════════════ */}
      {/* SPLASH SCREEN                                                  */}
      {/* ═══════════════════════════════════════════════════════════════ */}
      {splashRendered && (
        <div
          className={`fixed inset-0 z-50 flex flex-col items-center justify-center transition-opacity duration-500 ease-in-out select-none ${isDark ? 'bg-[#0F172A]' : 'bg-[#F8FAFC]'
            } ${splashVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
        >
          <div className="flex flex-col items-center justify-center gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo-humas.png"
              alt="Logo Humas Polinela"
              className="w-24 h-24 sm:w-28 sm:h-28 object-contain drop-shadow-sm animate-pulse"
            />
            <div className="flex items-center gap-2.5 mt-2">
              <div
                className={`w-5 h-5 border-2 border-t-transparent rounded-full animate-spin ${isDark ? 'border-[#38BDF8]' : 'border-[#003D58]'
                  }`}
              />
              <span
                className={`text-xs font-semibold tracking-wider uppercase ${isDark ? 'text-slate-300' : 'text-slate-500'
                  }`}
              >
                Memuat...
              </span>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════ */}
      {/* 1. TOP HEADER BAR — SOLID MATTE, CENTERED BRANDING             */}
      {/* ═══════════════════════════════════════════════════════════════ */}
      <header
        className={`min-h-[66px] py-2 sticky top-0 z-40 px-4 sm:px-6 flex items-center justify-between xl:grid xl:grid-cols-[1fr_auto_1fr] gap-3 shrink-0 border-b transition-colors duration-200 ${isDark
          ? 'bg-[#1E293B] border-slate-700'
          : 'bg-white border-slate-200'
          }`}
      >
        {/* LEFT CONTROLS: Otomatis disembunyikan penuh saat mode Fullscreen aktif */}
        {isFullscreen ? (
          <div className="hidden xl:block" aria-hidden="true" />
        ) : (
          <div className="flex items-center gap-2 shrink-0 xl:justify-self-start">
            <button
              type="button"
              onClick={handleBackToDashboard}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${isDark
                ? 'border-slate-600 bg-[#0F172A] hover:bg-slate-800 text-slate-200'
                : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                }`}
              title="Kembali ke Dashboard Utama"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Kembali</span>
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${isDark
                ? 'bg-[#0284C7] hover:bg-[#0369A1] text-white'
                : 'bg-[#003D58] hover:bg-[#002F44] text-white'
                }`}
              title="Layar Penuh TV (F / F11)"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span className="hidden 2xl:inline">Layar Penuh</span>
            </button>

            <button
              type="button"
              onClick={toggleDarkMode}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${isDark
                ? 'border-slate-600 bg-[#0F172A] hover:bg-slate-800 text-amber-300'
                : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                }`}
              title={isDark ? 'Beralih ke Mode Terang (Tombol D)' : 'Beralih ke Mode Gelap (Tombol D)'}
            >
              {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5 text-[#003D58]" />}
              <span className="hidden sm:inline">{isDark ? 'Mode Terang' : 'Mode Gelap'}</span>
            </button>

            <div
              className={`hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-mono font-medium ${isDark
                ? 'bg-[#0F172A] border-slate-600 text-slate-200'
                : 'bg-white border-slate-200 text-slate-700'
                }`}
              title="Hitung mundur pembaruan otomatis data"
            >
              <button
                type="button"
                onClick={() => setIsPaused((p) => !p)}
                className="p-0.5 rounded hover:opacity-80 transition-opacity cursor-pointer"
                title={isPaused ? 'Lanjutkan Auto-Refresh' : 'Jeda Auto-Refresh'}
              >
                {isPaused ? (
                  <Play className="w-3 h-3 text-amber-400" />
                ) : (
                  <Pause className={`w-3 h-3 ${isDark ? 'text-slate-400' : 'text-slate-500'}`} />
                )}
              </button>
              <span className="text-[11px] font-semibold">
                {isPaused ? <span className="text-amber-500 font-bold">JEDA</span> : `${countdown}s`}
              </span>
              <button
                type="button"
                onClick={() => loadData(false)}
                disabled={refreshing}
                className="p-0.5 rounded hover:opacity-80 transition-opacity cursor-pointer disabled:opacity-50"
                title="Perbarui data sekarang (Tombol R)"
              >
                <RefreshCw
                  className={`w-3 h-3 ${refreshing ? 'animate-spin' : ''} ${isDark ? 'text-[#38BDF8]' : 'text-[#003D58]'
                    }`}
                />
              </button>
            </div>
          </div>
        )}

        {/* CENTER BRANDING LOCKUP: [Logo Polinela] + [Flat Title] + [P PRIMA] */}
        <div className="flex items-center justify-center gap-3.5 sm:gap-4 min-w-0 xl:justify-self-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo-polinela.png?v=hd"
            alt="Logo Politeknik Negeri Lampung"
            className="w-10 h-10 sm:w-11 sm:h-11 object-contain shrink-0 contrast-[1.04]"
          />

          {/* Clean flat title (Tanpa fill & tanpa efek kapsul kaca) */}
          <div className="flex flex-col items-center justify-center text-center min-w-0 px-1">
            <h1
              className={`text-sm sm:text-[18px] font-black tracking-tight uppercase leading-tight truncate ${isDark ? 'text-white' : 'text-[#0F172A]'
                }`}
            >
              DASHBOARD INFORMASI{' '}
              <span className={isDark ? 'text-[#38BDF8]' : 'text-[#0284C7]'}>HUMAS</span>
            </h1>
            <p
              className={`text-[9px] sm:text-[10.5px] font-semibold uppercase tracking-[0.15em] leading-tight mt-0.5 truncate ${isDark ? 'text-slate-400' : 'text-[#64748B]'
                }`}
            >
              JADWAL KEGIATAN KEHUMASAN POLINELA
            </p>
          </div>

          {/* PRIMA Symbol + PRIMA Wordmark + Subtitle */}
          <div className="hidden lg:flex items-center gap-2.5 shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/prima-symbol-clean-v10.png"
              alt="Simbol PRIMA"
              className="w-8 h-8 sm:w-9 sm:h-9 object-contain shrink-0"
            />
            <div className="flex flex-col items-center justify-center leading-none">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/prima-text-clean-v10.png"
                alt="PRIMA"
                className={`h-4 sm:h-[17px] w-auto object-contain ${isDark ? 'brightness-0 invert' : ''
                  }`}
              />
              <span
                className={`font-bold text-[8.5px] sm:text-[9px] leading-tight tracking-[0.04em] uppercase text-center whitespace-nowrap select-none mt-1 ${
                  isDark ? 'text-white' : 'text-[#003D58]'
                }`}
                style={{ fontFamily: "'Inter', 'Poppins', sans-serif" }}
              >
                PUBLIC RELATION MANAGEMENT
              </span>
            </div>
          </div>
        </div>

        {/* RIGHT CLOCK & DATE */}
        <div className="hidden md:flex items-center justify-end shrink-0 xl:justify-self-end" suppressHydrationWarning>
          <div className="text-right" suppressHydrationWarning>
            <div
              className={`text-[10.5px] font-medium leading-tight ${isDark ? 'text-slate-400' : 'text-slate-500'
                }`}
              suppressHydrationWarning
            >
              {formattedDate}
            </div>
            <div
              className={`text-lg sm:text-xl font-black font-mono tracking-wider leading-tight ${isDark ? 'text-white' : 'text-[#003D58]'
                }`}
              suppressHydrationWarning
            >
              {formattedClock}{' '}
              <span
                className={`text-xs font-sans font-bold ${isDark ? 'text-[#38BDF8]' : 'text-slate-400'
                  }`}
              >
                WIB
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* ═══════════════════════════════════════════════════════════════ */}
      {/* 2. MAIN BENTO TV GRID (VERTICAL AUTO-SLIDE)                    */}
      {/* ═══════════════════════════════════════════════════════════════ */}
      <main
        className="relative flex-1 min-h-0 w-full max-w-[1920px] mx-auto px-4 sm:px-5 py-3.5 flex flex-col gap-3.5 overflow-hidden"
        onTouchStart={(e) => {
          touchStartYRef.current = e.touches[0]?.clientY ?? null;
        }}
        onTouchEnd={(e) => {
          if (touchStartYRef.current === null) return;
          const endY = e.changedTouches[0]?.clientY ?? touchStartYRef.current;
          const deltaY = endY - touchStartYRef.current;
          touchStartYRef.current = null;
          if (Math.abs(deltaY) > 60) {
            if (deltaY < 0) handleNextSlide();
            else handlePrevSlide();
          }
        }}
      >
        {error && (
          <div
            className={`rounded-xl px-4 py-2 text-xs font-medium flex items-center justify-between shrink-0 border ${isDark
              ? 'bg-rose-950 border-rose-800 text-rose-200'
              : 'bg-rose-50 border-rose-200 text-rose-700'
              }`}
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>Koneksi data monitoring sempat terganggu. Sistem menyinkronkan ulang otomatis.</span>
            </div>
            <button
              type="button"
              onClick={() => loadData(false)}
              className="px-3 py-1 rounded-full bg-rose-600 text-white font-semibold text-[11px] hover:bg-rose-700 cursor-pointer"
            >
              Coba Lagi
            </button>
          </div>
        )}

        {/* Vertical 2-Slide Viewport */}
        <div
          className="relative flex-1 min-h-0 overflow-hidden"
          onWheel={(e) => {
            if (Math.abs(e.deltaY) < 35) return;
            const now = Date.now();
            if (now - wheelCooldownRef.current < 900) return;
            wheelCooldownRef.current = now;
            if (e.deltaY > 0) setActiveSlide(1);
            else setActiveSlide(0);
          }}
        >
          {/* ════════════════ SLIDE 1: OPERASIONAL & LIVE MONITORING ════════════════ */}
          <div
            className={`absolute inset-0 flex flex-col min-h-0 transition-transform duration-700 ease-in-out ${activeSlide === 0 ? 'translate-y-0' : '-translate-y-full pointer-events-none'
              }`}
          >
            {/* ── 2-COLUMN BENTO TV GRID: LEFT (KEGIATAN + PIKET) & RIGHT (MAP + SOSMED) ── */}
            <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
              {/* ═══════════════════════════════════════════════════════════ */}
              {/* LEFT COLUMN (7 Cols): KEGIATAN HARI INI, MENDATANG & PIKET  */}
              {/* ═══════════════════════════════════════════════════════════ */}
              <div className="lg:col-span-7 min-h-0 flex flex-col gap-4">
                {/* PANEL 1 (LEFT TOP): KEGIATAN HARI INI */}
                <section
                  className={`flex-[1.22] min-h-[260px] lg:min-h-0 rounded-2xl border shadow-xs flex flex-col overflow-hidden transition-colors duration-300 ${panelSurface}`}
                >
                  <div
                    className={`px-5 py-2.5 border-b flex items-center justify-between gap-3 shrink-0 transition-colors duration-300 ${panelHeaderCls}`}
                  >
                    <div>
                      <h2 className={`text-sm font-bold leading-snug ${panelTitleCls}`}>
                        Kegiatan Hari Ini
                      </h2>
                      <p className={`text-[11px] ${panelSubCls}`}>
                        Jadwal kegiatan &amp; penugasan peliputan hari ini
                      </p>
                    </div>
                    <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold shrink-0 ${panelCountBadgeCls}`}>
                      {todayActivities.length} Kegiatan
                    </span>
                  </div>

                  {todayActivities.length === 0 ? (
                    <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
                      <div
                        className={`w-10 h-10 rounded-full flex items-center justify-center mb-2 ${isDark ? 'bg-[#152E47] text-slate-400' : 'bg-slate-100 text-slate-400'
                          }`}
                      >
                        <Calendar className="w-5 h-5" />
                      </div>
                      <p className={`text-xs font-bold ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                        Tidak ada kegiatan terjadwal untuk hari ini
                      </p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Kegiatan yang dijadwalkan untuk tanggal hari ini akan otomatis tampil di tabel ini.
                      </p>
                    </div>
                  ) : (
                    <div
                      ref={todayScrollRef}
                      className="flex-1 overflow-y-auto overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                    >
                      <table className="w-full text-left border-collapse">
                        <thead
                          className={`sticky top-0 z-10 border-b text-[10px] font-extrabold uppercase tracking-wider ${isDark
                            ? 'bg-[#0F172A] border-slate-700 text-slate-400'
                            : 'bg-[#F8FAFC] border-slate-200 text-slate-500'
                            }`}
                        >
                          <tr>
                            <th className="py-2 px-4 whitespace-nowrap w-[100px]">Waktu</th>
                            <th className="py-2 px-3 whitespace-nowrap w-[110px]">Tugas</th>
                            <th className="py-2 px-3">Kegiatan</th>
                            <th className="py-2 px-3 w-[135px]">Lokasi</th>
                            <th className="py-2 px-3 w-[105px]">Petugas</th>
                            <th className="py-2 px-3 whitespace-nowrap w-[100px]">Status</th>
                            <th className="py-2 px-4 w-[145px]">Catatan</th>
                          </tr>
                        </thead>
                        <tbody
                          className={`divide-y text-xs ${isDark ? 'divide-slate-700' : 'divide-slate-100'
                            }`}
                        >
                          {todayActivities.map((act: any) => {
                            const statusPill = getTvStatusPill(act.status, isDark);
                            const taskTags = extractTaskTags(act.category);
                            const petugas = extractPetugasNames(act);
                            const sourceLabel =
                              act.surat?.institution ||
                              act.surat?.sender ||
                              act.pic?.fullName ||
                              'Internal Polinela';
                            const notesText = act.description || act.surat?.notes || '-';

                            return (
                              <tr
                                key={act.id}
                                className={`transition-colors align-middle ${isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-50'
                                  }`}
                              >
                                <td
                                  className={`py-2.5 px-4 font-semibold whitespace-nowrap text-[11.5px] ${isDark ? 'text-slate-200' : 'text-slate-700'
                                    }`}
                                >
                                  {act.startTime ? (
                                    <div>
                                      <span>{act.startTime}</span>
                                      {act.endTime && (
                                        <span className="text-slate-400"> - {act.endTime}</span>
                                      )}
                                    </div>
                                  ) : (
                                    <span>Seharian</span>
                                  )}
                                </td>

                                <td className="py-2.5 px-3">
                                  <div className="flex flex-col items-start gap-1">
                                    {taskTags.map((tag, i) => (
                                      <span
                                        key={`${tag}-${i}`}
                                        className={`inline-flex items-center px-2.5 py-0.5 rounded-md border text-[10px] font-semibold whitespace-nowrap ${isDark
                                          ? 'bg-[#0F172A] text-slate-200 border-slate-700'
                                          : 'bg-slate-100 text-[#003D58] border-slate-200'
                                          }`}
                                      >
                                        {tag}
                                      </span>
                                    ))}
                                  </div>
                                </td>

                                <td className="py-2.5 px-3 min-w-[170px]">
                                  <p
                                    className={`font-bold leading-snug line-clamp-2 text-[12px] ${isDark ? 'text-white' : 'text-[#0F172A]'
                                      }`}
                                  >
                                    {act.title}
                                  </p>
                                  <p className="text-[10px] font-medium text-slate-400 uppercase tracking-wide mt-0.5 truncate max-w-[240px]">
                                    PIC / Unit: {sourceLabel}
                                  </p>
                                </td>

                                <td
                                  className={`py-2.5 px-3 text-[11px] leading-snug ${isDark ? 'text-slate-300' : 'text-slate-600'
                                    }`}
                                >
                                  <span className="line-clamp-2">{act.location || '-'}</span>
                                </td>

                                <td
                                  className={`py-2.5 px-3 text-[11px] font-semibold leading-snug ${isDark ? 'text-[#38BDF8]' : 'text-[#003D58]'
                                    }`}
                                >
                                  <span className="line-clamp-2">{petugas}</span>
                                </td>

                                <td className="py-2.5 px-3 whitespace-nowrap">
                                  <span
                                    className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[9.5px] font-extrabold tracking-wide uppercase ${statusPill.cls}`}
                                  >
                                    {statusPill.label}
                                  </span>
                                </td>

                                <td
                                  className={`py-2.5 px-4 text-[11px] leading-snug ${isDark ? 'text-slate-400' : 'text-slate-500'
                                    }`}
                                >
                                  <span className="line-clamp-2">{notesText}</span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                {/* BOTTOM SUB-GRID (LEFT COLUMN): KEGIATAN MENDATANG & JADWAL PIKET */}
                <div className="flex-1 min-h-[220px] lg:min-h-0 grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
                  {/* PANEL 2A (LEFT BOTTOM-LEFT): KEGIATAN MENDATANG */}
                  <section
                    className={`min-h-[220px] lg:min-h-0 rounded-2xl border shadow-xs flex flex-col overflow-hidden transition-colors duration-300 ${panelSurface}`}
                  >
                    <div
                      className={`px-5 py-2.5 border-b flex items-center justify-between gap-3 shrink-0 transition-colors duration-300 ${panelHeaderCls}`}
                    >
                      <div>
                        <h2 className={`text-sm font-bold leading-snug ${panelTitleCls}`}>
                          Kegiatan Mendatang
                        </h2>
                        <p className={`text-[11px] ${panelSubCls}`}>
                          Rencana jadwal kegiatan kehumasan berikutnya
                        </p>
                      </div>
                      <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold shrink-0 ${panelCountBadgeCls}`}>
                        {upcomingActivities.length} Kegiatan
                      </span>
                    </div>

                    {upcomingActivities.length === 0 ? (
                      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
                        <p className={`text-xs font-semibold ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          Belum ada kegiatan mendatang yang terjadwal
                        </p>
                      </div>
                    ) : (
                      <div
                        ref={upcomingScrollRef}
                        className="flex-1 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden p-3 space-y-2"
                      >
                        {upcomingActivities.map((act: any) => {
                          const d = new Date(act.date);
                          const dayNum = !Number.isNaN(d.getTime())
                            ? String(d.getDate()).padStart(2, '0')
                            : '--';
                          const monthStr = !Number.isNaN(d.getTime())
                            ? MONTH_SHORT_ID[d.getMonth()]
                            : '';
                          const statusPill = getTvStatusPill(act.status, isDark);
                          const unitInfo =
                            act.surat?.institution ||
                            act.pic?.fullName ||
                            extractPetugasNames(act);

                          return (
                            <div
                              key={act.id}
                              className={`flex items-center gap-3 p-2.5 rounded-xl border transition-all ${itemCardCls}`}
                            >
                              <div
                                className={`w-11 h-11 rounded-xl border flex flex-col items-center justify-center shrink-0 ${isDark
                                  ? 'bg-[#1E293B] border-slate-700'
                                  : 'bg-[#F0F9FF] border-sky-100'
                                  }`}
                              >
                                <span
                                  className={`text-sm font-extrabold leading-none ${isDark ? 'text-[#60A5FA]' : 'text-[#003D58]'
                                    }`}
                                >
                                  {dayNum}
                                </span>
                                <span
                                  className={`text-[9px] font-bold uppercase mt-0.5 ${isDark ? 'text-slate-300' : 'text-[#64748B]'
                                    }`}
                                >
                                  {monthStr}
                                </span>
                              </div>

                              <div className="min-w-0 flex-1">
                                <p
                                  className={`text-xs font-bold truncate ${isDark ? 'text-white' : 'text-[#0F172A]'
                                    }`}
                                >
                                  {act.title}
                                </p>
                                <p
                                  className={`text-[10.5px] truncate mt-0.5 flex items-center gap-1 ${isDark ? 'text-slate-400' : 'text-slate-500'
                                    }`}
                                >
                                  <MapPin
                                    className={`w-3 h-3 shrink-0 ${isDark ? 'text-[#38BDF8]' : 'text-[#0F766E]'
                                      }`}
                                  />
                                  <span className="truncate">
                                    {act.location || 'Polinela'} • PIC: {unitInfo}
                                  </span>
                                </p>
                              </div>

                              <span
                                className={`inline-flex items-center px-2.5 py-1 rounded-full text-[9.5px] font-extrabold uppercase shrink-0 ${statusPill.cls}`}
                              >
                                {statusPill.label}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>

                  {/* PANEL 2B (LEFT BOTTOM-RIGHT): JADWAL PIKET */}
                  <section
                    className={`min-h-[220px] lg:min-h-0 rounded-2xl border shadow-xs flex flex-col overflow-hidden transition-colors duration-300 ${panelSurface}`}
                  >
                    <div
                      className={`px-5 py-2.5 border-b flex items-center justify-between gap-3 shrink-0 transition-colors duration-300 ${panelHeaderCls}`}
                    >
                      <div>
                        <h2 className={`text-sm font-bold leading-snug ${panelTitleCls}`}>
                          Jadwal Piket
                        </h2>
                        <p className={`text-[11px] ${panelSubCls}`}>
                          Daftar petugas piket operasional kehumasan
                        </p>
                      </div>
                      <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold shrink-0 ${panelCountBadgeCls}`}>
                        {activePiketSchedules.length} Piket
                      </span>
                    </div>

                    {activePiketSchedules.length === 0 ? (
                      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
                        <p className={`text-xs font-semibold ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          Belum ada jadwal piket yang terjadwal
                        </p>
                      </div>
                    ) : (
                      <div
                        ref={piketScrollRef}
                        className="flex-1 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden p-3 space-y-2"
                      >
                        {activePiketSchedules.map((sched: any, idx: number) => {
                          const d = new Date(sched.date);
                          const dayNum = !Number.isNaN(d.getTime())
                            ? String(d.getDate()).padStart(2, '0')
                            : '--';
                          const monthStr = !Number.isNaN(d.getTime())
                            ? MONTH_SHORT_ID[d.getMonth()]
                            : '';
                          const isToday =
                            toLocalDateKey(sched.date) === toLocalDateKey(currentTime);
                          const memberName =
                            sched.user?.fullName || sched.userName || 'Petugas Humas';
                          const timeRange =
                            sched.startTime && sched.endTime
                              ? `${sched.startTime} - ${sched.endTime} WIB`
                              : sched.shift || 'Jam Kerja';
                          const locText = sched.location || 'Kantor Humas';

                          const piketBadge =
                            sched.status === 'SEDANG_BERLANGSUNG'
                              ? {
                                label: 'Berlangsung',
                                cls: isDark
                                  ? 'bg-[#0F766E] text-white'
                                  : 'bg-[#C0FFEA] text-[#0F766E]',
                              }
                              : sched.status === 'SELESAI'
                                ? {
                                  label: 'Selesai',
                                  cls: isDark
                                    ? 'bg-[#065F46] text-emerald-100'
                                    : 'bg-emerald-100 text-emerald-800',
                                }
                                : isToday
                                  ? {
                                    label: 'Hari Ini',
                                    cls: isDark
                                      ? 'bg-[#0F766E] text-white'
                                      : 'bg-[#C0FFEA] text-[#0F766E]',
                                  }
                                  : {
                                    label: 'Terjadwal',
                                    cls: isDark
                                      ? 'bg-[#1E3A8A] text-blue-100'
                                      : 'bg-[#E0E7FF] text-[#4338CA]',
                                  };

                          return (
                            <div
                              key={sched.id || idx}
                              className={`flex items-center gap-3 p-2.5 rounded-xl border transition-all ${itemCardCls}`}
                            >
                              <div
                                className={`w-11 h-11 rounded-xl border flex flex-col items-center justify-center shrink-0 ${isToday
                                  ? isDark
                                    ? 'bg-[#0F766E] border-[#0F766E]'
                                    : 'bg-[#C0FFEA] border-[#99F6E4]'
                                  : isDark
                                    ? 'bg-[#1E293B] border-slate-700'
                                    : 'bg-[#F0F9FF] border-sky-100'
                                  }`}
                              >
                                <span
                                  className={`text-sm font-extrabold leading-none ${isToday
                                    ? isDark
                                      ? 'text-white'
                                      : 'text-[#0F766E]'
                                    : isDark
                                      ? 'text-[#60A5FA]'
                                      : 'text-[#003D58]'
                                    }`}
                                >
                                  {dayNum}
                                </span>
                                <span
                                  className={`text-[9px] font-bold uppercase mt-0.5 ${isToday && isDark
                                    ? 'text-teal-100'
                                    : isDark
                                      ? 'text-slate-300'
                                      : 'text-[#64748B]'
                                    }`}
                                >
                                  {monthStr}
                                </span>
                              </div>

                              <div className="min-w-0 flex-1">
                                <p
                                  className={`text-xs font-bold truncate ${isDark ? 'text-white' : 'text-[#0F172A]'
                                    }`}
                                >
                                  {memberName}
                                </p>
                                <p
                                  className={`text-[10.5px] truncate mt-0.5 flex items-center gap-1 ${isDark ? 'text-slate-400' : 'text-slate-500'
                                    }`}
                                >
                                  <Clock
                                    className={`w-3 h-3 shrink-0 ${isDark ? 'text-[#38BDF8]' : 'text-[#003D58]'
                                      }`}
                                  />
                                  <span className="truncate">
                                    {timeRange} • {locText}
                                  </span>
                                </p>
                              </div>

                              <span
                                className={`inline-flex items-center px-2.5 py-1 rounded-full text-[9.5px] font-extrabold uppercase shrink-0 ${piketBadge.cls}`}
                              >
                                {piketBadge.label}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                </div>
              </div>

              {/* ═══════════════════════════════════════════════════════════ */}
              {/* RIGHT COLUMN (5 Cols): LIVE LOCATION MAP & KONTEN SOSMED   */}
              {/* ═══════════════════════════════════════════════════════════ */}
              <div className="lg:col-span-5 min-h-0 flex flex-col gap-4">
                {/* PANEL 3 (RIGHT TOP): LIVE LOCATION TIM HUMAS */}
                <section
                  className={`flex-[0.96] min-h-[250px] lg:min-h-0 rounded-2xl border shadow-xs flex flex-col overflow-hidden transition-colors duration-300 ${panelSurface}`}
                >
                  <div
                    className={`px-5 py-2.5 border-b flex items-center justify-between gap-3 flex-wrap shrink-0 transition-colors duration-300 ${panelHeaderCls}`}
                  >
                    <div>
                      <h2 className={`text-sm font-bold leading-snug ${panelTitleCls}`}>
                        Live Location Tim Humas
                      </h2>
                      <p className={`text-[11px] ${panelSubCls}`}>
                        Pantau posisi tim lapangan secara real-time di area kampus
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowPersonnelModal(true)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${isDark
                          ? 'bg-[#0F766E] hover:bg-[#115E59] text-white'
                          : 'bg-[#C0FFEA] hover:bg-[#99F6E4] text-[#0F766E]'
                          }`}
                        title="Lihat daftar GPS personel"
                      >
                        <Radio className="w-3.5 h-3.5 animate-pulse" />
                        <span>{onlinePersonnel.length} Online</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleZoomIn}
                        className={`p-1.5 rounded-lg border cursor-pointer ${isDark
                          ? 'border-slate-700 bg-[#0F172A] text-slate-300 hover:bg-slate-800'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        title="Perbesar Peta"
                      >
                        <ZoomIn className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={handleZoomOut}
                        className={`p-1.5 rounded-lg border cursor-pointer ${isDark
                          ? 'border-slate-700 bg-[#0F172A] text-slate-300 hover:bg-slate-800'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        title="Perkecil Peta"
                      >
                        <ZoomOut className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={handleRecenter}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${isDark
                          ? 'border-slate-700 bg-[#0F172A] text-[#38BDF8] hover:bg-slate-800'
                          : 'border-slate-200 text-[#003D58] hover:bg-slate-50'
                          }`}
                        title="Pusatkan ke Kampus Polinela"
                      >
                        <LocateFixed className="w-3 h-3" />
                        <span>Pusatkan</span>
                      </button>
                    </div>
                  </div>

                  <div className="p-3 flex-1 min-h-0 flex flex-col">
                    <div
                      className={`relative flex-1 min-h-[185px] w-full rounded-xl overflow-hidden border ${isDark ? 'border-slate-700' : 'border-slate-200'
                        }`}
                    >
                      <CampusMap
                        locations={locations}
                        center={mapCenter}
                        zoom={mapZoom}
                        recenterTrigger={recenterTrigger}
                        zoomInTrigger={zoomInTrigger}
                        zoomOutTrigger={zoomOutTrigger}
                        height="h-full"
                      />
                    </div>
                  </div>
                </section>

                {/* PANEL 4 (RIGHT BOTTOM): KONTEN MEDIA SOSIAL TERBARU */}
                <section
                  className={`flex-[1.14] min-h-[260px] lg:min-h-0 rounded-2xl border shadow-xs flex flex-col overflow-hidden transition-colors duration-300 ${panelSurface}`}
                >
                  <div
                    className={`px-5 py-2.5 border-b flex items-center justify-between gap-3 shrink-0 transition-colors duration-300 ${panelHeaderCls}`}
                  >
                    <div>
                      <h2 className={`text-sm font-bold leading-snug ${panelTitleCls}`}>
                        Konten Media Sosial Terbaru
                      </h2>
                      <p className={`text-[11px] ${panelSubCls}`}>
                        Publikasi resmi Instagram, TikTok, dan YouTube @polinela.official
                      </p>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full text-[10px] font-bold shrink-0 ${panelCountBadgeCls}`}
                      suppressHydrationWarning
                    >
                      Update: {formattedLastUpdate} WIB
                    </span>
                  </div>

                  {topSocialCards.length === 0 && !featuredSocialCard ? (
                    <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
                      <div
                        className={`w-10 h-10 rounded-full flex items-center justify-center mb-2 ${isDark ? 'bg-[#152E47] text-slate-400' : 'bg-slate-100 text-slate-400'
                          }`}
                      >
                        <Sparkles className="w-5 h-5" />
                      </div>
                      <p className={`text-xs font-bold ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                        Memuat konten resmi @polinela.official...
                      </p>
                    </div>
                  ) : (
                    <div className="flex-1 overflow-y-auto [scrollbar-width:thin] p-3.5 flex flex-col gap-3">
                      {/* Top 2 Compact Social Cards (Instagram & TikTok @polinela.official) */}
                      {topSocialCards.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {topSocialCards.map((item: any) => {
                            const thumbSrc = item.thumbnailUrl || item.mediaUrl || '';
                            const hasImg = isValidImageSrc(thumbSrc);
                            const pubDate = item.publishedAt ? new Date(item.publishedAt) : null;
                            const dateStr =
                              pubDate && !Number.isNaN(pubDate.getTime())
                                ? `${pubDate.toLocaleDateString('id-ID', {
                                  day: 'numeric',
                                  month: 'short',
                                })}, ${formatHourMinWIB(pubDate)}`
                                : '-';

                            return (
                              <a
                                key={item.id}
                                href={item.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`group border rounded-xl p-3 flex flex-col gap-2 transition-all ${itemCardCls}`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <PlatformLabel platform={item.platform} dark={isDark} />
                                  <ExternalLink
                                    className={`w-3 h-3 transition-colors shrink-0 ${isDark
                                      ? 'text-slate-400 group-hover:text-[#38BDF8]'
                                      : 'text-slate-400 group-hover:text-[#003D58]'
                                      }`}
                                  />
                                </div>

                                <div className="flex gap-2.5 flex-1 min-h-0">
                                  <div
                                    className={`w-[74px] aspect-[4/5] rounded-lg overflow-hidden border shrink-0 flex items-center justify-center ${isDark
                                      ? 'border-[#214365] bg-[#0A1928]'
                                      : 'border-slate-200 bg-white'
                                      }`}
                                  >
                                    {hasImg ? (
                                      // eslint-disable-next-line @next/next/no-img-element
                                      <img
                                        src={thumbSrc}
                                        alt={item.title}
                                        referrerPolicy="no-referrer"
                                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                                      />
                                    ) : (
                                      <ImageIcon
                                        className={`w-5 h-5 ${isDark ? 'text-slate-500' : 'text-[#003D58]/35'
                                          }`}
                                      />
                                    )}
                                  </div>

                                  <div className="min-w-0 flex-1 flex flex-col justify-between">
                                    <div>
                                      <h3
                                        className={`text-[11.5px] font-extrabold leading-snug line-clamp-2 ${isDark ? 'text-white' : 'text-[#003D58]'
                                          }`}
                                      >
                                        {item.title}
                                      </h3>
                                      <p
                                        className={`text-[10.5px] leading-relaxed line-clamp-2 mt-0.5 ${isDark ? 'text-slate-300' : 'text-slate-600'
                                          }`}
                                      >
                                        {item.caption || 'Publikasi resmi Kehumasan Politeknik Negeri Lampung.'}
                                      </p>
                                    </div>
                                    <div
                                      className={`flex items-center justify-between gap-1.5 text-[9.5px] font-medium pt-1.5 mt-1 border-t ${isDark
                                        ? 'border-[#1E3C5A] text-slate-400'
                                        : 'border-slate-200/70 text-slate-400'
                                        }`}
                                    >
                                      <span
                                        className={`truncate font-semibold ${isDark ? 'text-[#60A5FA]' : 'text-slate-500'
                                          }`}
                                      >
                                        {item.metricsLabel || '@polinela.official'}
                                      </span>
                                      <span className="shrink-0">{dateStr}</span>
                                    </div>
                                  </div>
                                </div>
                              </a>
                            );
                          })}
                        </div>
                      )}

                      {/* Bottom Featured Wide Card (YouTube @polinela.official) */}
                      {featuredSocialCard && (() => {
                        const thumbSrc = featuredSocialCard.thumbnailUrl || featuredSocialCard.mediaUrl || '';
                        const hasImg = isValidImageSrc(thumbSrc);
                        const pubDate = featuredSocialCard.publishedAt
                          ? new Date(featuredSocialCard.publishedAt)
                          : null;
                        const dateStr =
                          pubDate && !Number.isNaN(pubDate.getTime())
                            ? `${pubDate.toLocaleDateString('id-ID', {
                              day: 'numeric',
                              month: 'short',
                            })}, ${formatHourMinWIB(pubDate)}`
                            : '-';

                        return (
                          <a
                            href={featuredSocialCard.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`group flex-1 border rounded-xl p-3 flex flex-col gap-2 transition-all ${itemCardCls}`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <PlatformLabel platform={featuredSocialCard.platform} dark={isDark} />
                              <span
                                className={`inline-flex items-center gap-1 text-[10px] font-semibold transition-colors ${isDark
                                  ? 'text-slate-400 group-hover:text-[#38BDF8]'
                                  : 'text-slate-400 group-hover:text-[#003D58]'
                                  }`}
                              >
                                <span>@polinela.official</span>
                                <ExternalLink className="w-3 h-3" />
                              </span>
                            </div>
                            <div className="flex flex-col sm:flex-row gap-3 flex-1 min-h-0 items-stretch">
                              <div
                                className={`sm:w-[42%] aspect-video rounded-lg overflow-hidden border shrink-0 flex items-center justify-center ${isDark
                                  ? 'border-[#214365] bg-[#0A1928]'
                                  : 'border-slate-200 bg-white'
                                  }`}
                              >
                                {hasImg ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img
                                    src={thumbSrc}
                                    alt={featuredSocialCard.title}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                                  />
                                ) : (
                                  <ImageIcon
                                    className={`w-6 h-6 ${isDark ? 'text-slate-500' : 'text-[#003D58]/35'
                                      }`}
                                  />
                                )}
                              </div>
                              <div className="flex-1 min-w-0 flex flex-col justify-between">
                                <div>
                                  <h3
                                    className={`text-xs font-extrabold uppercase leading-snug line-clamp-2 ${isDark ? 'text-white' : 'text-[#003D58]'
                                      }`}
                                  >
                                    {featuredSocialCard.title}
                                  </h3>
                                  <p
                                    className={`text-[10.5px] leading-relaxed line-clamp-2 mt-1 ${isDark ? 'text-slate-300' : 'text-slate-600'
                                      }`}
                                  >
                                    {featuredSocialCard.caption || 'Video resmi kanal YouTube Politeknik Negeri Lampung.'}
                                  </p>
                                </div>
                                <div
                                  className={`flex items-center justify-between gap-2 text-[10px] font-medium pt-1.5 mt-1 border-t ${isDark
                                    ? 'border-[#1E3C5A] text-slate-400'
                                    : 'border-slate-200/70 text-slate-400'
                                    }`}
                                >
                                  <span
                                    className={`truncate font-semibold ${isDark ? 'text-[#60A5FA]' : 'text-slate-500'
                                      }`}
                                  >
                                    {featuredSocialCard.metricsLabel || '@polinela.official'}
                                  </span>
                                  <span className="shrink-0 flex items-center gap-1">
                                    <Clock className="w-3 h-3" />
                                    {dateStr}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </a>
                        );
                      })()}
                    </div>
                  )}
                </section>
              </div>
            </div>
          </div>

          {/* ════════════════ SLIDE 2: GRAFIK DASHBOARD & INFO PENTING ════════════════ */}
          <div
            className={`absolute inset-0 flex flex-col gap-3 min-h-0 overflow-y-auto lg:overflow-hidden transition-transform duration-700 ease-in-out ${activeSlide === 1 ? 'translate-y-0' : 'translate-y-full pointer-events-none'
              }`}
          >
            {(() => {
              const stats = dashboardSummary?.statistics || dashboardSummary?.stats || {};
              const monthlyData =
                dashboardSummary?.monthlyStats && dashboardSummary.monthlyStats.length > 0
                  ? dashboardSummary.monthlyStats.map((m: any) => ({
                    month: m.month,
                    kegiatan: Number(m.kegiatan) || 0,
                    konten: Number(m.konten) || 0,
                  }))
                  : [
                    { month: 'Jun', kegiatan: 0, konten: 0 },
                    { month: 'Jul', kegiatan: 0, konten: 0 },
                    { month: 'Agu', kegiatan: 0, konten: 0 },
                    { month: 'Sep', kegiatan: 0, konten: 0 },
                    { month: 'Okt', kegiatan: 0, konten: 0 },
                    { month: 'Nov', kegiatan: activities.length, konten: contentPlans.length },
                  ];
              const maxChartVal = Math.max(
                4,
                ...monthlyData.map((d: any) => Math.max(d.kegiatan, d.konten))
              );

              const agenda = dashboardSummary?.agendaAnalytics || {
                periodLabel: '3 BULAN TERAKHIR',
                totalActivities: stats.totalActivities ?? activities.length,
                busiestMonth: { month: '-', count: 0 },
                serviceFrequencies: [],
                monthlyTotals: [],
                serviceComparison: [],
                totalInternal: 0,
                totalEksternal: 0,
              };

              // Fallback live aggregation from activities when analytics arrays are empty
              const monthShortNames = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
              const fallbackMonthlyTotals = (() => {
                const counts: Record<string, number> = {};
                activities.forEach((a: any) => {
                  const d = a?.date ? new Date(a.date) : null;
                  if (d && !isNaN(d.getTime())) {
                    const key = monthShortNames[d.getMonth()];
                    counts[key] = (counts[key] || 0) + 1;
                  }
                });
                const entries = Object.entries(counts).map(([shortMonth, count]) => ({ shortMonth, count }));
                return entries.length > 0 ? entries : monthlyData.slice(-4).map((m: any) => ({ shortMonth: m.month, count: m.kegiatan }));
              })();

              const fallbackServiceFreq = (() => {
                const catMap: Record<string, number> = {};
                activities.forEach((a: any) => {
                  const cat = (a?.category || 'Peliputan').trim();
                  catMap[cat] = (catMap[cat] || 0) + 1;
                });
                return Object.entries(catMap)
                  .map(([name, count]) => ({ name, count }))
                  .sort((a, b) => b.count - a.count)
                  .slice(0, 7);
              })();

              const fallbackServiceComp = (() => {
                let ekst = 0;
                let intr = 0;
                activities.forEach((a: any) => {
                  const c = String(a?.category || '').toLowerCase();
                  if (c.includes('eksternal') || c.includes('undangan') || a?.surat) ekst += 1;
                  else intr += 1;
                });
                return {
                  ekst,
                  intr,
                  rows: monthlyData.slice(-3).map((m: any, i: number, arr: any[]) => ({
                    month: m.month,
                    eksternal: i === arr.length - 1 ? ekst : Math.ceil((m.kegiatan || 0) / 2),
                    internal: i === arr.length - 1 ? intr : Math.floor((m.kegiatan || 0) / 2),
                  })),
                };
              })();

              const monthlyAgendaData =
                Array.isArray(agenda.monthlyTotals) && agenda.monthlyTotals.length > 0
                  ? agenda.monthlyTotals
                  : fallbackMonthlyTotals;
              const serviceFreqData =
                Array.isArray(agenda.serviceFrequencies) && agenda.serviceFrequencies.length > 0
                  ? agenda.serviceFrequencies.slice(0, 7)
                  : fallbackServiceFreq;
              const serviceComparisonData =
                Array.isArray(agenda.serviceComparison) && agenda.serviceComparison.length > 0
                  ? agenda.serviceComparison
                  : fallbackServiceComp.rows;

              const totalEkst = (agenda.totalEksternal || 0) + (agenda.totalInternal || 0) > 0 ? agenda.totalEksternal : fallbackServiceComp.ekst;
              const totalIntr = (agenda.totalEksternal || 0) + (agenda.totalInternal || 0) > 0 ? agenda.totalInternal : fallbackServiceComp.intr;
              const totalSplit = Math.max(1, totalEkst + totalIntr);
              const ekstPct = Math.round((totalEkst / totalSplit) * 100);

              const onlineCount = locations.filter((l) => l.isOnline).length;
              const totalPersonnel = Math.max(locations.length, stats.timHumasUsers ?? 0, 1);
              const onlinePct = Math.min(100, Math.round((onlineCount / totalPersonnel) * 100));

              const totalActivities = stats.totalActivities ?? activities.length;
              const activeActivitiesCount = stats.activeActivities ?? activities.filter((a) => ['DITUGASKAN', 'BERLANGSUNG', 'PROSES'].includes(a.status)).length;
              const completedActivities = stats.completedActivities ?? activities.filter((a) => a.status === 'SELESAI').length;
              const completionPct = totalActivities > 0 ? Math.min(100, Math.round((completedActivities / totalActivities) * 100)) : 0;

              const totalContents = stats.totalContentPlans ?? contentPlans.length;
              const activeContentCount = stats.activeContentPlans ?? contentPlans.filter((c) => !['PUBLISHED', 'SELESAI'].includes(c.status)).length;
              const publishedCount = (stats.publishedContent ?? 0) + (stats.completedContent ?? 0) || contentPlans.filter((c) => ['PUBLISHED', 'SELESAI'].includes(c.status)).length;
              const publishPct = totalContents > 0 ? Math.min(100, Math.round((publishedCount / totalContents) * 100)) : 0;

              const totalEqUnits = stats.totalEquipmentUnits ?? 0;
              const unitsAvail = stats.unitsAvailable ?? 0;
              const unitsBorrowed = stats.unitsBorrowed ?? 0;
              const eqAvailPct = totalEqUnits > 0 ? Math.min(100, Math.round((unitsAvail / totalEqUnits) * 100)) : 100;

              const actionItems: any[] = Array.isArray(dashboardSummary?.actionItems) ? dashboardSummary.actionItems : [];
              const dueLoansList: any[] = Array.isArray(dashboardSummary?.dueLoansList) ? dashboardSummary.dueLoansList : [];

              return (
                <>
                  {/* TOP ROW: 4 KARTU RINGKASAN BERSIH (FLAT TANPA EFEK GARIS TEPI) */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
                    {/* KPI 1: Capaian Kegiatan */}
                    <div className={`rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 ${panelSurface}`}>
                      <div className="min-w-0">
                        <p className={`text-[10.5px] font-bold uppercase tracking-wider ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          Total Kegiatan
                        </p>
                        <p className={`text-2xl font-black leading-tight mt-0.5 ${isDark ? 'text-white' : 'text-[#003D58]'}`}>
                          {totalActivities}
                        </p>
                        <p className={`text-[11px] mt-0.5 truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          {todayActivities.length} hari ini • {activeActivitiesCount} berjalan • {completedActivities} selesai
                        </p>
                      </div>
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-slate-800 text-sky-400' : 'bg-slate-100 text-[#003D58]'}`}>
                        <Calendar className="w-5 h-5" />
                      </div>
                    </div>

                    {/* KPI 2: Produksi Content Plan */}
                    <div className={`rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 ${panelSurface}`}>
                      <div className="min-w-0">
                        <p className={`text-[10.5px] font-bold uppercase tracking-wider ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          Content Plan
                        </p>
                        <p className={`text-2xl font-black leading-tight mt-0.5 ${isDark ? 'text-white' : 'text-[#003D58]'}`}>
                          {totalContents}
                        </p>
                        <p className={`text-[11px] mt-0.5 truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          {activeContentCount} diproses • {publishedCount} tayang
                        </p>
                      </div>
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-slate-800 text-teal-400' : 'bg-slate-100 text-[#003D58]'}`}>
                        <Sparkles className="w-5 h-5" />
                      </div>
                    </div>

                    {/* KPI 3: Kesiapan Inventaris Alat */}
                    <div className={`rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 ${panelSurface}`}>
                      <div className="min-w-0">
                        <p className={`text-[10.5px] font-bold uppercase tracking-wider ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          Inventaris Alat
                        </p>
                        <p className={`text-2xl font-black leading-tight mt-0.5 ${isDark ? 'text-white' : 'text-[#003D58]'}`}>
                          {unitsAvail}/{totalEqUnits}
                        </p>
                        <p className={`text-[11px] mt-0.5 truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          {stats.totalEquipmentTypes ?? 0} jenis • {unitsBorrowed} unit dipakai
                        </p>
                      </div>
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-slate-800 text-cyan-400' : 'bg-slate-100 text-[#003D58]'}`}>
                        <Package className="w-5 h-5" />
                      </div>
                    </div>

                    {/* KPI 4: Kehadiran Tim & Piket */}
                    <div className={`rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 ${panelSurface}`}>
                      <div className="min-w-0">
                        <p className={`text-[10.5px] font-bold uppercase tracking-wider ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          Personel &amp; Piket
                        </p>
                        <p className={`text-2xl font-black leading-tight mt-0.5 ${isDark ? 'text-white' : 'text-[#003D58]'}`}>
                          {onlineCount}/{locations.length || totalPersonnel}
                        </p>
                        <p className={`text-[11px] mt-0.5 truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          {dutySchedules.length} jadwal piket • {stats.totalUsers ?? locations.length} personel
                        </p>
                      </div>
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-slate-800 text-emerald-400' : 'bg-slate-100 text-[#003D58]'}`}>
                        <Users className="w-5 h-5" />
                      </div>
                    </div>
                  </div>

                  {/* MAIN 12-COL BENTO GRID: LEFT 8 COLS (4 CHARTS) + RIGHT 4 COLS (CONTENT PIPELINE & OPERATIONAL ALERTS) */}
                  <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch">
                    {/* LEFT 8 COLS: 2 TOP CHARTS + 1 BOTTOM FULL-WIDTH CHART */}
                    <div className="lg:col-span-8 min-h-0 grid grid-cols-1 md:grid-cols-2 gap-3.5 items-stretch">
                      {/* CHART 1 (TOP LEFT): Total Agenda per Bulan */}
                      <section className={`rounded-2xl border shadow-xs flex flex-col overflow-hidden min-h-[195px] ${panelSurface}`}>
                        <div className={`px-4 py-2 border-b flex items-center justify-between gap-2 shrink-0 ${panelHeaderCls}`}>
                          <div className="flex items-center gap-2 min-w-0">
                            <BarChart3 className={`w-4 h-4 shrink-0 ${isDark ? 'text-sky-400' : 'text-[#003D58]'}`} />
                            <h3 className={`text-[11.5px] font-extrabold uppercase tracking-wider truncate ${isDark ? 'text-white' : 'text-[#003D58]'}`}>
                              Total Agenda per Bulan
                            </h3>
                          </div>
                          {agenda.busiestMonth?.month && agenda.busiestMonth.month !== '-' ? (
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${isDark ? 'bg-sky-950 text-sky-300' : 'bg-[#E6F1F5] text-[#003D58]'}`}>
                              Puncak: {agenda.busiestMonth.month} ({agenda.busiestMonth.count})
                            </span>
                          ) : (
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${isDark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'}`}>
                              {agenda.periodLabel || 'Periode Aktif'}
                            </span>
                          )}
                        </div>
                        <div className="flex-1 px-3 py-2 flex flex-col justify-center">
                          <DashboardAgendaMonthlyChart data={monthlyAgendaData} />
                        </div>
                      </section>

                      {/* CHART 2 (TOP RIGHT): Kategori Layanan Humas */}
                      <section className={`rounded-2xl border shadow-xs flex flex-col overflow-hidden min-h-[195px] ${panelSurface}`}>
                        <div className={`px-4 py-2 border-b flex items-center justify-between gap-2 shrink-0 ${panelHeaderCls}`}>
                          <div className="flex items-center gap-2 min-w-0">
                            <CheckCircle2 className={`w-4 h-4 shrink-0 ${isDark ? 'text-teal-400' : 'text-[#0F766E]'}`} />
                            <h3 className={`text-[11.5px] font-extrabold uppercase tracking-wider truncate ${isDark ? 'text-white' : 'text-[#003D58]'}`}>
                              Kategori Layanan Humas
                            </h3>
                          </div>
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${isDark ? 'bg-teal-950 text-teal-300' : 'bg-[#C0FFEA]/60 text-[#0F766E]'}`}>
                            {serviceFreqData.length} Kategori
                          </span>
                        </div>
                        <div className="flex-1 px-3 py-2 flex flex-col justify-center">
                          <DashboardServiceFreqChart data={serviceFreqData} />
                        </div>
                      </section>

                      {/* CHART 3 (BOTTOM FULL-WIDTH): Grafik Kegiatan & Konten (6 Bulan) */}
                      <section className={`md:col-span-2 rounded-2xl border shadow-xs flex flex-col overflow-hidden min-h-[205px] ${panelSurface}`}>
                        <div className={`px-4 py-2 border-b flex items-center justify-between gap-2 shrink-0 ${panelHeaderCls}`}>
                          <div className="flex items-center gap-2 min-w-0">
                            <TrendingUp className={`w-4 h-4 shrink-0 ${isDark ? 'text-sky-400' : 'text-[#003D58]'}`} />
                            <h3 className={`text-[11.5px] font-extrabold uppercase tracking-wider truncate ${isDark ? 'text-white' : 'text-[#003D58]'}`}>
                              Grafik Kegiatan &amp; Konten (6 Bulan)
                            </h3>
                          </div>
                          <div className="flex items-center gap-2.5 text-[10px] font-semibold shrink-0">
                            <span className="inline-flex items-center gap-1">
                              <span className="w-2 h-2 rounded-full bg-[#003D58]" />
                              <span className={isDark ? 'text-slate-300' : 'text-slate-600'}>Kegiatan</span>
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <span className="w-2 h-2 rounded-full bg-[#35C6D4]" />
                              <span className={isDark ? 'text-slate-300' : 'text-slate-600'}>Konten</span>
                            </span>
                          </div>
                        </div>
                        <div className="flex-1 px-4 py-2 flex flex-col justify-center">
                          <DashboardMonthlyChart data={monthlyData} maxVal={maxChartVal} />
                        </div>
                      </section>
                    </div>

                    {/* RIGHT 4 COLS: PIPELINE KONTEN & INFO OPERASIONAL PENTING */}
                    <div className="lg:col-span-4 min-h-0 flex flex-col gap-3.5">
                      {/* PANEL KANAN ATAS: PIPELINE CONTENT PLAN TERBARU */}
                      <section className={`flex-[1.15] min-h-0 rounded-2xl border shadow-xs flex flex-col overflow-hidden ${panelSurface}`}>
                        <div className={`px-4 py-2 border-b flex items-center justify-between gap-2 shrink-0 ${panelHeaderCls}`}>
                          <div className="flex items-center gap-2 min-w-0">
                            <Sparkles className={`w-4 h-4 shrink-0 ${isDark ? 'text-teal-400' : 'text-[#0F766E]'}`} />
                            <h3 className={`text-[11.5px] font-extrabold uppercase tracking-wider truncate ${isDark ? 'text-white' : 'text-[#003D58]'}`}>
                              Content Plan
                            </h3>
                          </div>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${isDark ? 'bg-teal-950 text-teal-300' : 'bg-[#C0FFEA]/70 text-[#0F766E]'}`}>
                            {contentPlans.length} Konten
                          </span>
                        </div>
                        <div className="flex-1 min-h-0 p-3 space-y-2 overflow-y-auto">
                          {contentPlans.length === 0 ? (
                            <div className="h-full flex flex-col items-center justify-center text-center py-6">
                              <Sparkles className="w-6 h-6 text-slate-300 mb-1.5" />
                              <p className={`text-xs font-semibold ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                                Belum ada antrean Content Plan
                              </p>
                            </div>
                          ) : (
                            contentPlans.slice(0, 4).map((cp: any, idx: number) => {
                              const st = String(cp.status || 'PROSES').toUpperCase();
                              const isDone = st === 'PUBLISHED' || st === 'SELESAI';
                              const isApproved = st === 'DISETUJUI';
                              const statusBadgeCls = isDone
                                ? 'bg-emerald-100 text-emerald-800'
                                : isApproved
                                  ? 'bg-sky-100 text-sky-800'
                                  : st.includes('REVISI')
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-slate-100 text-slate-700';
                              const statusLabel = isDone
                                ? 'TAYANG'
                                : isApproved
                                  ? 'DISETUJUI'
                                  : st.includes('MENUNGGU')
                                    ? 'REVIEW'
                                    : st;
                              return (
                                <div
                                  key={cp.id || idx}
                                  className={`p-2.5 rounded-xl border flex items-center justify-between gap-2.5 ${isDark ? 'bg-slate-900/60 border-slate-700/80' : 'bg-slate-50/80 border-slate-200/70'
                                    }`}
                                >
                                  <div className="min-w-0 flex-1">
                                    <p className={`text-xs font-bold truncate ${isDark ? 'text-white' : 'text-slate-800'}`}>
                                      {cp.title}
                                    </p>
                                    <div className="flex items-center gap-2 mt-1 flex-wrap">
                                      <PlatformLabel platform={cp.platform} />
                                      <span className={`text-[10.5px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                                        • PIC: {cp.picName || 'Tim Humas'}
                                      </span>
                                    </div>
                                  </div>
                                  <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-extrabold shrink-0 ${statusBadgeCls}`}>
                                    {statusLabel}
                                  </span>
                                </div>
                              );
                            })
                          )}
                        </div>
                      </section>

                      {/* PANEL KANAN BAWAH: INFO PENTING, TINDAK LANJUT & PEMINJAMAN ALAT */}
                      <section className={`flex-1 min-h-0 rounded-2xl border shadow-xs flex flex-col overflow-hidden ${panelSurface}`}>
                        <div className={`px-4 py-2 border-b flex items-center justify-between gap-2 shrink-0 ${panelHeaderCls}`}>
                          <div className="flex items-center gap-2 min-w-0">
                            <AlertCircle className={`w-4 h-4 shrink-0 ${isDark ? 'text-amber-400' : 'text-[#003D58]'}`} />
                            <h3 className={`text-[11.5px] font-extrabold uppercase tracking-wider truncate ${isDark ? 'text-white' : 'text-[#003D58]'}`}>
                              Info Penting &amp; Tindak Lanjut
                            </h3>
                          </div>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${isDark ? 'bg-sky-950 text-sky-300' : 'bg-[#E6F1F5] text-[#003D58]'}`}>
                            Live Status
                          </span>
                        </div>
                        <div className="flex-1 min-h-0 p-3 flex flex-col justify-between gap-2 overflow-y-auto">
                          {/* Action items summary pills */}
                          <div className="grid grid-cols-2 gap-2">
                            <div className={`p-2.5 rounded-xl border ${isDark ? 'bg-slate-900/60 border-slate-700' : 'bg-[#F8FAFC] border-slate-200/80'}`}>
                              <p className={`text-[10px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                                Menunggu Persetujuan
                              </p>
                              <p className={`text-lg font-black leading-tight mt-0.5 ${isDark ? 'text-amber-300' : 'text-[#003D58]'}`}>
                                {(stats.pendingApprovalActivities ?? 0) + (stats.waitingContent ?? 0)}
                              </p>
                            </div>
                            <div className={`p-2.5 rounded-xl border ${isDark ? 'bg-slate-900/60 border-slate-700' : 'bg-[#F8FAFC] border-slate-200/80'}`}>
                              <p className={`text-[10px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                                Verifikasi Dokumentasi
                              </p>
                              <p className={`text-lg font-black leading-tight mt-0.5 ${isDark ? 'text-sky-300' : 'text-[#007985]'}`}>
                                {stats.pendingVerificationActivities ?? 0}
                              </p>
                            </div>
                          </div>

                          {/* Active loans or action alerts */}
                          <div className="space-y-1.5">
                            {dueLoansList.length > 0 ? (
                              dueLoansList.slice(0, 2).map((ln: any, idx: number) => (
                                <div
                                  key={ln.id || idx}
                                  className={`px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-[11px] ${ln.status === 'TERLAMBAT'
                                    ? isDark
                                      ? 'bg-rose-950/60 border-rose-800 text-rose-200'
                                      : 'bg-rose-50 border-rose-200 text-rose-800'
                                    : isDark
                                      ? 'bg-amber-950/40 border-amber-800/70 text-amber-200'
                                      : 'bg-amber-50/80 border-amber-200 text-amber-900'
                                    }`}
                                >
                                  <span className="font-bold truncate">Peminjam: {ln.borrowerName}</span>
                                  <span className="text-[10px] font-extrabold uppercase shrink-0">
                                    {ln.status === 'TERLAMBAT' ? 'TERLAMBAT' : 'DIPINJAM'}
                                  </span>
                                </div>
                              ))
                            ) : actionItems.some((a) => a.count > 0) ? (
                              actionItems
                                .filter((a) => a.count > 0)
                                .slice(0, 2)
                                .map((item: any) => (
                                  <div
                                    key={item.id}
                                    className={`px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-[11px] ${isDark ? 'bg-slate-900/60 border-slate-700 text-slate-200' : 'bg-sky-50/70 border-sky-200 text-[#003D58]'
                                      }`}
                                  >
                                    <span className="font-semibold truncate">{item.label}</span>
                                    <span className="px-2 py-0.5 rounded-full bg-[#003D58] text-white text-[10px] font-bold shrink-0">
                                      {item.count}
                                    </span>
                                  </div>
                                ))
                            ) : (
                              <div
                                className={`px-3 py-2.5 rounded-xl border flex items-center gap-2 text-[11px] ${isDark ? 'bg-emerald-950/40 border-emerald-800/60 text-emerald-300' : 'bg-emerald-50/80 border-emerald-200 text-emerald-800'
                                  }`}
                              >
                                <CheckCircle2 className="w-4 h-4 shrink-0" />
                                <span className="font-semibold">Seluruh inventaris &amp; agenda terkendali tanpa kendala terlambat.</span>
                              </div>
                            )}
                          </div>
                        </div>
                      </section>
                    </div>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      </main>

      {/* ═══════════════════════════════════════════════════════════════ */}
      {/* 3. BOTTOM RUNNING TICKER BAR (INFO TERKINI)                    */}
      {/* ═══════════════════════════════════════════════════════════════ */}
      <footer
        className={`h-10 border-t px-4 sm:px-6 flex items-center justify-between gap-4 shrink-0 z-30 transition-colors duration-200 ${isDark
          ? 'bg-[#1E293B] border-slate-700'
          : 'bg-white border-slate-200'
          }`}
      >
        <div
          className={`inline-flex items-center gap-2 px-3 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider shrink-0 ${isDark
            ? 'bg-[#0F766E] text-white'
            : 'bg-[#C0FFEA] text-[#0F766E]'
            }`}
        >
          <span
            className={`w-2 h-2 rounded-full animate-pulse ${isDark ? 'bg-white' : 'bg-[#0F766E]'
              }`}
          />
          <span>Info Terkini</span>
        </div>

        <div className="flex-1 overflow-hidden relative min-w-0">
          <div
            className={`animate-humas-ticker text-xs font-medium ${isDark ? 'text-slate-200' : 'text-slate-700'
              }`}
          >
            {[...tickerItems, ...tickerItems].map((text, idx) => (
              <span key={idx} className="inline-flex items-center mx-6">
                <span className="w-1.5 h-1.5 rounded-full bg-[#35C6D4] mr-2.5 shrink-0" />
                <span>{text}</span>
              </span>
            ))}
          </div>
        </div>

        <div
          className={`hidden md:flex items-center gap-3 text-[11px] font-medium shrink-0 border-l pl-4 ${isDark
            ? 'border-slate-700 text-slate-400'
            : 'border-slate-200 text-slate-500'
            }`}
          suppressHydrationWarning
        >
          <span className={`font-semibold ${isDark ? 'text-[#38BDF8]' : 'text-[#003D58]'}`}>
            Bandar Lampung
          </span>
          <span>•</span>
          <span suppressHydrationWarning>Last Update: {formattedLastUpdate} WIB</span>
        </div>
      </footer>

      {/* ─── PERSONNEL GPS MODAL ─── */}
      {showPersonnelModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={() => setShowPersonnelModal(false)}
        >
          <div
            className={`rounded-2xl border shadow-xl w-full max-w-md overflow-hidden ${isDark ? 'bg-[#1E293B] border-slate-700' : 'bg-white border-slate-200'
              }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className={`px-5 py-4 border-b flex items-center justify-between ${isDark ? 'bg-[#1E293B] border-slate-700' : 'bg-white border-slate-100'
                }`}
            >
              <div>
                <h3 className={`text-sm font-extrabold ${isDark ? 'text-white' : 'text-[#003D58]'}`}>
                  Status GPS Tim Humas
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {onlinePersonnel.length} online • {offlinePersonnel.length} offline
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPersonnelModal(false)}
                className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${isDark
                  ? 'bg-[#0F172A] hover:bg-slate-800 text-slate-300'
                  : 'bg-slate-50 hover:bg-slate-100 text-slate-500'
                  }`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div
              className={`p-4 max-h-[60vh] overflow-y-auto divide-y ${isDark ? 'divide-slate-700' : 'divide-slate-100'
                }`}
            >
              {locations.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-6">
                  Belum ada data lokasi tim humas.
                </p>
              ) : (
                locations.map((loc, idx) => {
                  const color = getAvatarColor(idx);
                  return (
                    <div key={loc.id || idx} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0"
                          style={{ backgroundColor: color.bg, color: color.text }}
                        >
                          {getInitials(loc.user?.fullName)}
                        </div>
                        <div className="min-w-0">
                          <p
                            className={`text-xs font-bold truncate ${isDark ? 'text-white' : 'text-slate-800'
                              }`}
                          >
                            {loc.user?.fullName || 'Personel Humas'}
                          </p>
                          <p className="text-[11px] text-slate-400 truncate">
                            {loc.latitude.toFixed(5)}, {loc.longitude.toFixed(5)}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold ${loc.isOnline
                          ? isDark
                            ? 'bg-[#0F766E] text-white'
                            : 'bg-[#C0FFEA] text-[#0F766E]'
                          : isDark
                            ? 'bg-slate-800 text-slate-400'
                            : 'bg-slate-100 text-slate-500'
                          }`}
                      >
                        {loc.isOnline ? 'Online' : 'Offline'}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
