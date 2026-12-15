import { Inject, Injectable, Logger } from '@nestjs/common';
import { PAYMENTS_CONFIG, PaymentsConfig } from '../config';

export interface BookingToPay {
  id: string;
  reference: string;
  status: string;
  customerId: string;
  total: number;
  currency: string;
  holdExpiresAt: string;
  title: string;
  locale: 'fr' | 'en' | 'ar';
}

export class BookingNotFound extends Error {}

/**
 * Reads bookings from the booking API with this service's own token (OAuth2
 * client credentials, cached until shortly before it expires). The amount to
 * charge always comes from here, never from the browser.
 */
@Injectable()
export class BookingClient {
  private readonly logger = new Logger(BookingClient.name);
  private token?: { value: string; expiresAt: number };

  constructor(@Inject(PAYMENTS_CONFIG) private readonly config: PaymentsConfig) {}

  async get(bookingId: string): Promise<BookingToPay> {
    let res = await this.call(bookingId);
    if (res.status === 401) {
      this.token = undefined; // rotated keys or expired token: get a new one once
      res = await this.call(bookingId);
    }
    if (res.status === 404) throw new BookingNotFound(bookingId);
    if (!res.ok) throw new Error(`Booking API answered ${res.status}`);
    return (await res.json()) as BookingToPay;
  }

  private async call(bookingId: string): Promise<Response> {
    return fetch(`${this.config.bookingApiUrl}/api/internal/bookings/${encodeURIComponent(bookingId)}`, {
      headers: { Authorization: `Bearer ${await this.serviceToken()}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(5_000),
    });
  }

  private async serviceToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now() + 30_000) return this.token.value;
    const res = await fetch(`${this.config.gatewayUrl}/auth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId: this.config.clientId, clientSecret: this.config.clientSecret }),
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) {
      this.logger.error(`Service token refused (${res.status})`);
      throw new Error('Cannot authenticate to the gateway');
    }
    const body = (await res.json()) as { accessToken: string; expiresIn: number };
    this.token = { value: body.accessToken, expiresAt: Date.now() + body.expiresIn * 1000 };
    return body.accessToken;
  }
}
