import { Injectable } from '@nestjs/common';

export interface TrafficLogEntry {
  id: number;
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
  ip: string;
  userAgent: string;
  timestamp: string;
}

interface EndpointAccumulator {
  hits: number;
  errors: number;
  totalDurationMs: number;
  lastStatus: number;
  lastHitAt: string;
}

interface MinuteBucket {
  minuteKey: string;
  label: string;
  total: number;
  errors: number;
  totalDurationMs: number;
}

const MAX_RECENT_LOGS = 60;
const MAX_TIMELINE_MINUTES = 20;

@Injectable()
export class TrafficMetricsService {
  private readonly startedAt = Date.now();
  private sequence = 0;
  private totalRequests = 0;
  private totalDurationMs = 0;
  private statusBuckets = {
    s2xx: 0,
    s3xx: 0,
    s4xx: 0,
    s5xx: 0,
  };
  private readonly recentLogs: TrafficLogEntry[] = [];
  private readonly endpointStats = new Map<string, EndpointAccumulator>();
  private readonly minuteBuckets = new Map<string, MinuteBucket>();

  recordRequest(entry: {
    method: string;
    path: string;
    statusCode: number;
    durationMs: number;
    ip: string;
    userAgent: string;
  }) {
    const cleanPath = entry.path.split('?')[0] || '/';
    // Jangan hitung polling dari dashboard monitoring sendiri agar grafik trafik akurat
    if (cleanPath === '/api/system/metrics') {
      return;
    }

    const now = new Date();
    const timestamp = now.toISOString();
    this.sequence += 1;
    this.totalRequests += 1;
    this.totalDurationMs += entry.durationMs;

    if (entry.statusCode >= 500) {
      this.statusBuckets.s5xx += 1;
    } else if (entry.statusCode >= 400) {
      this.statusBuckets.s4xx += 1;
    } else if (entry.statusCode >= 300) {
      this.statusBuckets.s3xx += 1;
    } else {
      this.statusBuckets.s2xx += 1;
    }

    // Ring buffer log terbaru
    this.recentLogs.unshift({
      id: this.sequence,
      method: entry.method,
      path: entry.path,
      statusCode: entry.statusCode,
      durationMs: entry.durationMs,
      ip: entry.ip,
      userAgent: entry.userAgent.slice(0, 80),
      timestamp,
    });
    if (this.recentLogs.length > MAX_RECENT_LOGS) {
      this.recentLogs.length = MAX_RECENT_LOGS;
    }

    // Statistik per endpoint (normalisasi angka ID agar /api/users/12 -> /api/users/:id)
    const normalizedEndpoint = `${entry.method} ${cleanPath.replace(/\/\d+(?=\/|$)/g, '/:id')}`;
    const existing = this.endpointStats.get(normalizedEndpoint) || {
      hits: 0,
      errors: 0,
      totalDurationMs: 0,
      lastStatus: entry.statusCode,
      lastHitAt: timestamp,
    };
    existing.hits += 1;
    if (entry.statusCode >= 400) {
      existing.errors += 1;
    }
    existing.totalDurationMs += entry.durationMs;
    existing.lastStatus = entry.statusCode;
    existing.lastHitAt = timestamp;
    this.endpointStats.set(normalizedEndpoint, existing);

    // Batasi ukuran map endpoint agar memori tetap hemat
    if (this.endpointStats.size > 150) {
      const oldestKey = this.endpointStats.keys().next().value;
      if (oldestKey) {
        this.endpointStats.delete(oldestKey);
      }
    }

    // Bucket per menit untuk grafik timeline
    const minuteKey = this.getMinuteKey(now);
    const bucket = this.minuteBuckets.get(minuteKey) || {
      minuteKey,
      label: this.formatHourMinute(now),
      total: 0,
      errors: 0,
      totalDurationMs: 0,
    };
    bucket.total += 1;
    if (entry.statusCode >= 400) {
      bucket.errors += 1;
    }
    bucket.totalDurationMs += entry.durationMs;
    this.minuteBuckets.set(minuteKey, bucket);
    this.pruneOldBuckets(now);
  }

  getSnapshot() {
    const now = new Date();
    const timeline: Array<{
      label: string;
      total: number;
      errors: number;
      avgMs: number;
    }> = [];

    for (let i = MAX_TIMELINE_MINUTES - 1; i >= 0; i -= 1) {
      const d = new Date(now.getTime() - i * 60_000);
      const key = this.getMinuteKey(d);
      const bucket = this.minuteBuckets.get(key);
      timeline.push({
        label: this.formatHourMinute(d),
        total: bucket?.total ?? 0,
        errors: bucket?.errors ?? 0,
        avgMs:
          bucket && bucket.total > 0
            ? Math.round(bucket.totalDurationMs / bucket.total)
            : 0,
      });
    }

    const requestsLast1m = timeline[timeline.length - 1]?.total ?? 0;
    const requestsLast5m = timeline
      .slice(-5)
      .reduce((sum, item) => sum + item.total, 0);

    const topEndpoints = Array.from(this.endpointStats.entries())
      .map(([endpoint, stat]) => ({
        endpoint,
        hits: stat.hits,
        errors: stat.errors,
        avgMs: stat.hits > 0 ? Math.round(stat.totalDurationMs / stat.hits) : 0,
        lastStatus: stat.lastStatus,
        lastHitAt: stat.lastHitAt,
      }))
      .sort((a, b) => b.hits - a.hits)
      .slice(0, 12);

    const totalErrors = this.statusBuckets.s4xx + this.statusBuckets.s5xx;
    const errorRate =
      this.totalRequests > 0
        ? Number(((totalErrors / this.totalRequests) * 100).toFixed(2))
        : 0;

    return {
      startedAt: new Date(this.startedAt).toISOString(),
      totalRequests: this.totalRequests,
      requestsLast1m,
      requestsLast5m,
      avgDurationMs:
        this.totalRequests > 0
          ? Math.round(this.totalDurationMs / this.totalRequests)
          : 0,
      errorRate,
      statusBuckets: { ...this.statusBuckets },
      timeline,
      topEndpoints,
      recentLogs: this.recentLogs.slice(0, 40),
    };
  }

  private getMinuteKey(date: Date): string {
    return `${date.getUTCFullYear()}-${date.getUTCMonth()}-${date.getUTCDate()}-${date.getUTCHours()}-${date.getUTCMinutes()}`;
  }

  private formatHourMinute(date: Date): string {
    const wib = new Date(date.getTime() + 7 * 60 * 60 * 1000);
    const hh = String(wib.getUTCHours()).padStart(2, '0');
    const mm = String(wib.getUTCMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  private pruneOldBuckets(now: Date) {
    const validKeys = new Set<string>();
    for (let i = 0; i <= MAX_TIMELINE_MINUTES + 2; i += 1) {
      validKeys.add(this.getMinuteKey(new Date(now.getTime() - i * 60_000)));
    }
    for (const key of this.minuteBuckets.keys()) {
      if (!validKeys.has(key)) {
        this.minuteBuckets.delete(key);
      }
    }
  }
}
