import { Global, Module } from '@nestjs/common';
import { SystemController } from './system.controller';
import { TrafficMetricsService } from './traffic-metrics.service';

@Global()
@Module({
  controllers: [SystemController],
  providers: [TrafficMetricsService],
  exports: [TrafficMetricsService],
})
export class SystemModule {}
