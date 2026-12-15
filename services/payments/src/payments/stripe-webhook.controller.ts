import { BadRequestException, Controller, Headers, HttpCode, Inject, Logger, NotFoundException, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { webhooksTotal } from '../metrics';
import { PaymentsService } from './payments.service';
import { PAYMENT_PROVIDER, PaymentProvider } from './provider';
import { StripeProvider } from './stripe.provider';

/**
 * Public endpoint called by Stripe. No token: the request is trusted only if
 * its Stripe-Signature (HMAC of the raw body with the webhook secret, less
 * than five minutes old) is valid.
 */
@Controller('api/payments/webhooks')
export class StripeWebhookController {
  private readonly logger = new Logger(StripeWebhookController.name);

  constructor(
    private readonly payments: PaymentsService,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider,
  ) {}

  @Post('stripe')
  @HttpCode(200)
  async stripe(@Req() req: Request, @Headers('stripe-signature') signature: string | undefined) {
    if (!(this.provider instanceof StripeProvider)) throw new NotFoundException();
    if (!signature || !Buffer.isBuffer(req.body)) throw new BadRequestException('Signed Stripe event expected');
    let event;
    try {
      event = this.provider.verifyWebhook(req.body, signature);
    } catch {
      webhooksTotal.inc({ outcome: 'bad_signature' });
      this.logger.warn('Rejected a Stripe webhook with an invalid signature');
      throw new BadRequestException('Invalid signature');
    }
    // An error here returns 500: Stripe retries the event later.
    const outcome = await this.payments.handleProviderEvent(event as never);
    webhooksTotal.inc({ outcome });
    return { received: true, outcome };
  }
}
