import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import type { Request } from 'express';
import { readdir, stat, statfs } from 'node:fs/promises';
import * as os from 'node:os';
import { join } from 'node:path';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { PrismaService } from '../prisma/prisma.service';
import { TrafficMetricsService } from './traffic-metrics.service';

@ApiTags('System Monitoring')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('api/system')
export class SystemController {
  constructor(
    private readonly trafficMetrics: TrafficMetricsService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('metrics')
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Ambil metrik trafik HTTP, CPU, RAM, Disk, DB, dan file uploads VPS' })
  async getMetrics(@Req() req: Request) {
    const [disk, uploads, database] = await Promise.all([
      this.getDiskUsage(),
      this.getUploadsSummary(req),
      this.getDatabaseHealth(),
    ]);

    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = Math.max(0, totalMem - freeMem);
    const procMem = process.memoryUsage();
    const cpus = os.cpus();
    const loadAvg = os.loadavg();
    const coreCount = Math.max(1, cpus.length);
    const cpuLoadPercent = Math.min(
      100,
      Number(((loadAvg[0] / coreCount) * 100).toFixed(1)),
    );

    return {
      collectedAt: new Date().toISOString(),
      server: {
        hostname: os.hostname(),
        platform: `${os.type()} ${os.release()} (${os.arch()})`,
        nodeVersion: process.version,
        osUptimeSeconds: Math.floor(os.uptime()),
        appUptimeSeconds: Math.floor(process.uptime()),
        cpuModel: cpus[0]?.model || 'Unknown CPU',
        cpuCores: coreCount,
        loadAvg: loadAvg.map((v) => Number(v.toFixed(2))),
        cpuLoadPercent,
      },
      memory: {
        totalBytes: totalMem,
        usedBytes: usedMem,
        freeBytes: freeMem,
        usedPercent: Number(((usedMem / totalMem) * 100).toFixed(1)),
        processRssBytes: procMem.rss,
        processHeapUsedBytes: procMem.heapUsed,
      },
      disk,
      uploads,
      database,
      traffic: this.trafficMetrics.getSnapshot(),
    };
  }

  private async getDiskUsage() {
    try {
      const stats = await statfs(process.cwd());
      const totalBytes = Number(stats.blocks) * Number(stats.bsize);
      const freeBytes = Number(stats.bavail) * Number(stats.bsize);
      const usedBytes = Math.max(0, totalBytes - freeBytes);
      return {
        totalBytes,
        usedBytes,
        freeBytes,
        usedPercent:
          totalBytes > 0 ? Number(((usedBytes / totalBytes) * 100).toFixed(1)) : 0,
      };
    } catch {
      return {
        totalBytes: 0,
        usedBytes: 0,
        freeBytes: 0,
        usedPercent: 0,
      };
    }
  }

  private async getUploadsSummary(req: Request) {
    const uploadsDir = join(process.cwd(), 'uploads');
    const baseUrl = this.resolvePublicBaseUrl(req);
    try {
      const entries = await readdir(uploadsDir, { withFileTypes: true });
      const files: Array<{
        name: string;
        size: number;
        modifiedAt: string;
        url: string;
      }> = [];
      let totalBytes = 0;

      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const info = await stat(join(uploadsDir, entry.name));
        totalBytes += info.size;
        files.push({
          name: entry.name,
          size: info.size,
          modifiedAt: info.mtime.toISOString(),
          url: `${baseUrl}/uploads/${entry.name}`,
        });
      }

      files.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));

      return {
        fileCount: files.length,
        totalBytes,
        recentFiles: files.slice(0, 12),
      };
    } catch {
      return {
        fileCount: 0,
        totalBytes: 0,
        recentFiles: [],
      };
    }
  }

  private async getDatabaseHealth() {
    const start = Date.now();
    try {
      const [users, activities, incomingLetters, media] = await Promise.all([
        this.prisma.user.count(),
        this.prisma.activity.count(),
        this.prisma.incomingLetter.count(),
        this.prisma.media.count(),
      ]);
      return {
        status: 'UP' as const,
        latencyMs: Date.now() - start,
        counts: { users, activities, incomingLetters, media },
      };
    } catch (error) {
      return {
        status: 'DOWN' as const,
        latencyMs: Date.now() - start,
        error: error instanceof Error ? error.message : 'Database unreachable',
        counts: { users: 0, activities: 0, incomingLetters: 0, media: 0 },
      };
    }
  }

  private resolvePublicBaseUrl(req: Request): string {
    const configured = process.env['PUBLIC_BASE_URL']?.trim().replace(/\/+$/, '');
    if (configured) {
      return configured;
    }
    const forwardedProto = (req.headers['x-forwarded-proto'] as string | undefined)
      ?.split(',')[0]
      ?.trim();
    const forwardedHost = (req.headers['x-forwarded-host'] as string | undefined)
      ?.split(',')[0]
      ?.trim();
    const proto = forwardedProto || req.protocol || 'http';
    const host = forwardedHost || req.get('host') || 'localhost:3001';
    return `${proto}://${host}`;
  }
}
