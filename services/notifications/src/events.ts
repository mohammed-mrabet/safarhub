/**
 * Events consumed from the `safarhub.events` topic exchange (contract:
 * docs/EVENTS.md). Every message is validated before use: a malformed event
 * goes to the dead-letter queue instead of crashing the consumer.
 */
export const LOCALES = ['fr', 'en', 'ar'] as const;
export type Locale = (typeof LOCALES)[number];

interface Envelope<T extends string, P> {
  eventId: string;
  type: T;
  version: 1;
  occurredAt: string;
  payload: P;
}

export interface BookingRef {
  bookingId: string;
  reference: string;
  kind: 'stay' | 'excursion';
  status: string;
  orgId: string;
  customerId: string;
  guestName: string;
  guestEmail: string;
  locale: Locale;
  title: string;
  city: string | null;
  checkIn: string | null;
  checkOut: string | null;
  startsAt: string;
  adults: number;
  children: number;
  /** Centimes of MAD. */
  total: number;
  currency: string;
  paymentId: string | null;
}

export type BookingConfirmed = Envelope<'booking.confirmed', BookingRef>;
export type BookingExpired = Envelope<'booking.expired', BookingRef>;
export type BookingCancelled = Envelope<'booking.cancelled', BookingRef & { refundAmount: number; reason: string | null; cancelledBy: 'traveller' | 'partner' }>;
export type BookingStatusChanged = Envelope<'booking.status_changed', BookingRef & { from: string; to: string; changedBy: string }>;
export type PaymentRefunded = Envelope<'payment.refunded', {
  paymentId: string;
  bookingId: string;
  bookingReference: string;
  amount: number;
  currency: string;
  reason: string;
  customerEmail: string;
  locale: Locale;
}>;
export type DomainEvent = BookingConfirmed | BookingExpired | BookingCancelled | BookingStatusChanged | PaymentRefunded;

export class InvalidEventError extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function str(obj: Record<string, unknown>, key: string, max = 300): string {
  const v = obj[key];
  if (typeof v !== 'string' || v.length === 0 || v.length > max) {
    throw new InvalidEventError(`payload.${key} must be a non-empty string (max ${max})`);
  }
  return v;
}

function optStr(obj: Record<string, unknown>, key: string, max = 300): string | null {
  return obj[key] == null ? null : str(obj, key, max);
}

function int(obj: Record<string, unknown>, key: string, min = 0, max = 100_000_000): number {
  const v = obj[key];
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
    throw new InvalidEventError(`payload.${key} must be an integer between ${min} and ${max}`);
  }
  return v;
}

function day(obj: Record<string, unknown>, key: string): string | null {
  const v = optStr(obj, key, 10);
  if (v !== null && !DAY.test(v)) throw new InvalidEventError(`payload.${key} must be YYYY-MM-DD`);
  return v;
}

function email(obj: Record<string, unknown>, key: string): string {
  const v = str(obj, key, 254);
  if (!EMAIL.test(v)) throw new InvalidEventError(`payload.${key} is not an e-mail`);
  return v;
}

function locale(obj: Record<string, unknown>): Locale {
  return LOCALES.includes(obj.locale as Locale) ? (obj.locale as Locale) : 'fr';
}

function bookingRef(p: Record<string, unknown>): BookingRef {
  const kind = p.kind;
  if (kind !== 'stay' && kind !== 'excursion') throw new InvalidEventError('payload.kind must be stay or excursion');
  const bookingId = str(p, 'bookingId', 36);
  if (!UUID.test(bookingId)) throw new InvalidEventError('payload.bookingId must be a UUID');
  const startsAt = str(p, 'startsAt', 40);
  if (Number.isNaN(Date.parse(startsAt))) throw new InvalidEventError('payload.startsAt must be an ISO-8601 date');
  return {
    bookingId,
    reference: str(p, 'reference', 16),
    kind,
    status: str(p, 'status', 20),
    orgId: str(p, 'orgId', 64),
    customerId: str(p, 'customerId', 64),
    guestName: str(p, 'guestName', 120),
    guestEmail: email(p, 'guestEmail'),
    locale: locale(p),
    title: str(p, 'title', 300),
    city: optStr(p, 'city', 80),
    checkIn: day(p, 'checkIn'),
    checkOut: day(p, 'checkOut'),
    startsAt,
    adults: int(p, 'adults', 0, 50),
    children: int(p, 'children', 0, 50),
    total: int(p, 'total'),
    currency: str(p, 'currency', 3),
    paymentId: optStr(p, 'paymentId', 64),
  };
}

/** Parses and validates a raw message body. */
export function parseEvent(raw: Buffer | string): DomainEvent {
  let data: unknown;
  try {
    data = JSON.parse(raw.toString());
  } catch {
    throw new InvalidEventError('Body is not valid JSON');
  }
  if (typeof data !== 'object' || data === null) throw new InvalidEventError('Body must be an object');
  const e = data as Record<string, unknown>;
  if (typeof e.eventId !== 'string' || !UUID.test(e.eventId)) throw new InvalidEventError('eventId must be a UUID');
  if (e.version !== 1) throw new InvalidEventError(`Unsupported event version ${String(e.version)}`);
  if (typeof e.occurredAt !== 'string' || Number.isNaN(Date.parse(e.occurredAt))) {
    throw new InvalidEventError('occurredAt must be an ISO-8601 date');
  }
  if (typeof e.payload !== 'object' || e.payload === null) throw new InvalidEventError('payload must be an object');
  const p = e.payload as Record<string, unknown>;
  const base = { eventId: e.eventId, version: 1 as const, occurredAt: e.occurredAt };

  switch (e.type) {
    case 'booking.confirmed':
    case 'booking.expired':
      return { ...base, type: e.type, payload: bookingRef(p) };
    case 'booking.cancelled': {
      const by = p.cancelledBy;
      if (by !== 'traveller' && by !== 'partner') throw new InvalidEventError('payload.cancelledBy must be traveller or partner');
      return { ...base, type: e.type, payload: { ...bookingRef(p), refundAmount: int(p, 'refundAmount'), reason: optStr(p, 'reason', 300), cancelledBy: by } };
    }
    case 'booking.status_changed':
      return { ...base, type: e.type, payload: { ...bookingRef(p), from: str(p, 'from', 20), to: str(p, 'to', 20), changedBy: str(p, 'changedBy', 64) } };
    case 'payment.refunded':
      return {
        ...base,
        type: e.type,
        payload: {
          paymentId: str(p, 'paymentId', 64),
          bookingId: str(p, 'bookingId', 36),
          bookingReference: str(p, 'bookingReference', 16),
          amount: int(p, 'amount', 1),
          currency: str(p, 'currency', 3),
          reason: str(p, 'reason', 40),
          customerEmail: email(p, 'customerEmail'),
          locale: locale(p),
        },
      };
    default:
      throw new InvalidEventError(`Unknown event type ${String(e.type)}`);
  }
}
