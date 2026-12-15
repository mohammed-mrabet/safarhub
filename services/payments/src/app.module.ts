import { DynamicModule, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { JwksTokenVerifier, TOKEN_VERIFIER, TokenVerifier, TravellerGuard } from './common/auth';
import { PAYMENTS_CONFIG, PaymentsConfig } from './config';
import { HealthController } from './health.controller';
import { AmqpConnection } from './messaging/amqp';
import { BookingEventsConsumer } from './messaging/booking-events.consumer';
import { OutboxEvent } from './messaging/outbox-event.entity';
import { AmqpEventPublisher, EVENT_PUBLISHER, OutboxRelay } from './messaging/outbox.relay';
import { MetricsServer } from './metrics';
import { BookingClient } from './payments/booking-client';
import { Payment } from './payments/payment.entity';
import { PaymentsController } from './payments/payments.controller';
import { PaymentsService } from './payments/payments.service';
import { PAYMENT_PROVIDER, PaymentProvider, SimulatedProvider } from './payments/provider';
import { StripeProvider } from './payments/stripe.provider';
import { StripeWebhookController } from './payments/stripe-webhook.controller';
import { WebhookEvent } from './payments/webhook-event.entity';
import { Refund } from './payments/refund.entity';

export interface Overrides {
  verifier?: TokenVerifier;
  provider?: PaymentProvider;
}

@Module({})
export class AppModule {
  static forRoot(config: PaymentsConfig, overrides: Overrides = {}): DynamicModule {
    const entities = [Payment, Refund, OutboxEvent, WebhookEvent];
    return {
      module: AppModule,
      imports: [
        LoggerModule.forRoot({
          pinoHttp: {
            level: config.env === 'production' ? 'info' : config.env === 'test' ? 'silent' : 'debug',
            // Request bodies (card numbers) are never logged; nor are tokens.
            redact: ['req.headers.authorization', 'req.headers.cookie'],
          },
        }),
        TypeOrmModule.forRoot({
          type: config.db.type,
          ...(config.db.type === 'postgres' ? { url: config.db.url } : { database: config.db.url }),
          entities,
          synchronize: config.env !== 'production',
          migrationsRun: config.env === 'production',
          migrations: [__dirname + '/migrations/*.js'],
        } as never),
        TypeOrmModule.forFeature(entities),
      ],
      controllers: [PaymentsController, StripeWebhookController, HealthController],
      providers: [
        { provide: PAYMENTS_CONFIG, useValue: config },
        {
          provide: TOKEN_VERIFIER,
          useValue: overrides.verifier ?? new JwksTokenVerifier(`${config.gatewayUrl}/.well-known/jwks.json`, config.jwt.issuer, config.jwt.audience),
        },
        {
          provide: PAYMENT_PROVIDER,
          useValue: overrides.provider ?? (config.provider === 'stripe' ? new StripeProvider(config.stripe!) : new SimulatedProvider()),
        },
        { provide: EVENT_PUBLISHER, useClass: AmqpEventPublisher },
        TravellerGuard,
        BookingClient,
        PaymentsService,
        AmqpConnection,
        OutboxRelay,
        BookingEventsConsumer,
        MetricsServer,
      ],
    };
  }
}
