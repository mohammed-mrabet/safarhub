import { BadRequestException, Body, Controller, Get, Headers, HttpCode, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { AuthenticatedRequest, TravellerGuard } from '../common/auth';
import { IntentDto, PayDto } from './dto';
import { PaymentsService, present } from './payments.service';

const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{8,64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Controller('api/payments')
@UseGuards(TravellerGuard)
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  /**
   * 201 when the card was charged, 402 when it was declined (with a code the
   * site can explain). The same Idempotency-Key always gives the same answer.
   */
  @Post()
  @HttpCode(201)
  async pay(
    @Req() req: AuthenticatedRequest,
    @Body() dto: PayDto,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!key || !IDEMPOTENCY_KEY.test(key)) {
      throw new BadRequestException('An Idempotency-Key header (8 to 64 letters, digits, - or _) is required');
    }
    const payment = await this.payments.pay(req.user!, dto, key);
    if (payment.status === 'failed') res.status(402);
    return present(payment);
  }

  /** Which provider the checkout should use (simulated card form, or Stripe Elements with this publishable key). */
  @Get('config')
  config() {
    return this.payments.providerInfo();
  }

  /** Stripe: creates (or resumes) the PaymentIntent of a held booking; the browser confirms it with Stripe. */
  @Post('intents')
  @HttpCode(201)
  async intent(@Req() req: AuthenticatedRequest, @Body() dto: IntentDto, @Headers('idempotency-key') key: string | undefined) {
    if (!key || !IDEMPOTENCY_KEY.test(key)) {
      throw new BadRequestException('An Idempotency-Key header (8 to 64 letters, digits, - or _) is required');
    }
    const { payment, clientSecret, publishableKey } = await this.payments.createIntent(req.user!, dto, key);
    return { ...present(payment), clientSecret, publishableKey };
  }

  @Get()
  async list(@Req() req: AuthenticatedRequest, @Query('bookingId') bookingId: string | undefined) {
    if (!bookingId || !UUID.test(bookingId)) throw new BadRequestException('bookingId is required');
    return { items: (await this.payments.listForBooking(req.user!, bookingId)).map(present) };
  }
}
