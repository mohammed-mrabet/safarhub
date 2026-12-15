import { All, Controller, Inject, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { AuthenticatedRequest, Public } from '../auth/guards';
import { RequestWithId } from '../common/request-id.middleware';
import { GATEWAY_CONFIG, GatewayConfig } from '../config';
import { ProxyService } from './proxy.service';

/**
 * Entry points to the internal services:
 *  - /api/public/**    catalogue and search (booking API): no token, rate limited;
 *  - /api/payments/**  payments service: valid access token required;
 *  - /api/**           booking API (bookings, partner extranet): valid access token required.
 * Business authorization (whose booking, which organisation) is enforced again
 * by each service, which verifies the same token: the gateway is not the only lock.
 */
@Controller()
export class ProxyController {
  constructor(
    private readonly proxy: ProxyService,
    @Inject(GATEWAY_CONFIG) private readonly config: GatewayConfig,
  ) {}

  @Public()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @All('api/public/*path')
  forwardPublic(@Req() req: RequestWithId, @Res() res: Response): Promise<void> {
    return this.proxy.forward(req, res, req.id, this.config.bookingApiUrl);
  }

  /** Service-to-service endpoints are only reachable inside the network. */
  @Public()
  @All('api/internal/*path')
  internalNotExposed(@Res() res: Response): void {
    res.status(404).json({ statusCode: 404, message: 'Not Found' });
  }

  /** Card payments: a stricter limit, so card numbers cannot be tested in bulk. */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @All(['api/payments', 'api/payments/*path'])
  forwardPayments(@Req() req: AuthenticatedRequest & RequestWithId, @Res() res: Response): Promise<void> {
    return this.proxy.forward(req, res, req.id, this.config.paymentsApiUrl);
  }

  @All('api/*path')
  forwardPrivate(@Req() req: AuthenticatedRequest & RequestWithId, @Res() res: Response): Promise<void> {
    return this.proxy.forward(req, res, req.id, this.config.bookingApiUrl);
  }
}
