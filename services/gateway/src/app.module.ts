import { DynamicModule, MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { ServiceTokenController } from './auth/service-token';
import { JwtAuthGuard, RolesGuard } from './auth/guards';
import { RequestIdMiddleware } from './common/request-id.middleware';
import { GATEWAY_CONFIG, GatewayConfig } from './config';
import { HealthController } from './health/health.controller';
import { ProxyController } from './proxy/proxy.controller';
import { ProxyService } from './proxy/proxy.service';
import { MetricsMiddleware, MetricsServer } from './metrics/metrics';
import { KeysService } from './security/keys.service';
import { RefreshToken } from './users/refresh-token.entity';
import { User } from './users/user.entity';
import { UsersService } from './users/users.service';

@Module({})
export class AppModule implements NestModule {
  static forRoot(config: GatewayConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        LoggerModule.forRoot({
          pinoHttp: {
            level: config.env === 'production' ? 'info' : config.env === 'test' ? 'silent' : 'debug',
            genReqId: (req) => (req as unknown as { id?: string }).id ?? crypto.randomUUID(),
            // Secrets never reach the logs.
            redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
          },
        }),
        ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 120 }]),
        TypeOrmModule.forRoot({
          type: config.db.type,
          ...(config.db.type === 'postgres' ? { url: config.db.url } : { database: config.db.url }),
          entities: [User, RefreshToken],
          // Schema sync is convenient in dev/test; production uses explicit migrations.
          synchronize: config.env !== 'production',
          migrationsRun: config.env === 'production',
          migrations: [__dirname + '/migrations/*.js'],
        } as never),
        TypeOrmModule.forFeature([User, RefreshToken]),
      ],
      controllers: [AuthController, ServiceTokenController, HealthController, ProxyController],
      providers: [
        { provide: GATEWAY_CONFIG, useValue: config },
        KeysService,
        UsersService,
        AuthService,
        ProxyService,
        MetricsServer,
        // Order matters: rate limit, then authenticate, then authorize.
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    };
  }

  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware, MetricsMiddleware).forRoutes('*');
  }
}
