import { Injectable, NestMiddleware, Logger, Optional } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';
import { TrafficMetricsService } from '../../system/traffic-metrics.service';

@Injectable()
export class AuditLoggerMiddleware implements NestMiddleware {
  private readonly logger = new Logger('HTTP_AUDIT');

  constructor(
    @Optional() private readonly trafficMetrics?: TrafficMetricsService,
  ) {}

  private sanitizeUrl(url: string): string {
    return url.replace(
      /([?&](?:token|access_token|password|secret|key)=)[^&]*/gi,
      '$1[REDACTED]',
    );
  }

  use(req: Request, res: Response, next: NextFunction) {
    const { method, originalUrl, ip } = req;
    const safeUrl = this.sanitizeUrl(originalUrl);
    const userAgent = req.get('user-agent') || '';
    const forwardedFor = (req.headers?.['x-forwarded-for'] as string | undefined)
      ?.split(',')[0]
      ?.trim();
    const clientIp = forwardedFor || ip || '-';
    const startTime = Date.now();

    res.on('finish', () => {
      const { statusCode } = res;
      const responseTime = Date.now() - startTime;

      this.trafficMetrics?.recordRequest({
        method,
        path: safeUrl,
        statusCode,
        durationMs: responseTime,
        ip: clientIp,
        userAgent,
      });

      this.logger.log(
        `[${method}] ${safeUrl} -> ${statusCode} (${responseTime}ms) - IP: ${clientIp} - UA: ${userAgent.slice(0, 40)}`,
      );
    });

    next();
  }
}
