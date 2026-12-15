import { Controller, DynamicModule, Get, Module } from '@nestjs/common';
import { AmqpConsumer } from './amqp.consumer';
import { MetricsServer } from './metrics';
import { NOTIFICATIONS_CONFIG, NotificationsConfig } from './config';
import { Mailer, MAILER, SmtpMailer } from './mail';
import { EventProcessor, LIVE_PUBLISHER } from './processor';
import { RealtimeGateway } from './realtime.gateway';
import { JwksTokenVerifier, TOKEN_VERIFIER, TokenVerifier } from './token-verifier';

@Controller()
class HealthController {
  @Get('health')
  health() {
    return { status: 'ok' };
  }
}

export interface Overrides {
  mailer?: Mailer;
  verifier?: TokenVerifier;
}

@Module({})
export class AppModule {
  static forRoot(config: NotificationsConfig, overrides: Overrides = {}): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController],
      providers: [
        { provide: NOTIFICATIONS_CONFIG, useValue: config },
        { provide: MAILER, useValue: overrides.mailer ?? new SmtpMailer(config.smtpUrl, config.mailFrom) },
        {
          provide: TOKEN_VERIFIER,
          useValue: overrides.verifier ?? new JwksTokenVerifier(config.jwksUrl, config.jwtIssuer, config.jwtAudience),
        },
        RealtimeGateway,
        { provide: LIVE_PUBLISHER, useExisting: RealtimeGateway },
        EventProcessor,
        AmqpConsumer,
        MetricsServer,
      ],
    };
  }
}
