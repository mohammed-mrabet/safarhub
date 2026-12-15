import { InvalidEventError, parseEvent } from '../src/events';
import { BOOKING, buf, event } from './fixtures';

describe('event contract', () => {
  it('parses the booking and payment events', () => {
    expect(parseEvent(buf(event('booking.confirmed'))).type).toBe('booking.confirmed');
    expect(parseEvent(buf(event('booking.expired', { status: 'expired', paymentId: null }))).type).toBe('booking.expired');
    const cancelled = parseEvent(buf(event('booking.cancelled', { refundAmount: 85000, reason: null, cancelledBy: 'traveller' })));
    expect(cancelled.type === 'booking.cancelled' && cancelled.payload.refundAmount).toBe(85000);
    const moved = parseEvent(buf(event('booking.status_changed', { from: 'confirmed', to: 'checked_in', changedBy: 'p1' })));
    expect(moved.type === 'booking.status_changed' && moved.payload.to).toBe('checked_in');
    const refund = parseEvent(buf({
      eventId: '0b6f7c1e-1d2a-4c3b-9a8e-1f2e3d4c5b6a', type: 'payment.refunded', version: 1, occurredAt: '2027-01-15T09:30:00Z',
      payload: { paymentId: 'pay_1', bookingId: BOOKING.bookingId, bookingReference: 'SH-7K2M9QXA', amount: 1000, currency: 'MAD', reason: 'booking_expired', customerEmail: 'a@example.com', locale: 'ar' },
    }));
    expect(refund.type === 'payment.refunded' && refund.payload.locale).toBe('ar');
  });

  it('accepts an excursion (no dates of stay) and falls back to French for unknown languages', () => {
    const e = parseEvent(buf(event('booking.confirmed', { kind: 'excursion', checkIn: null, checkOut: null, city: null, locale: 'de' })));
    expect(e.type === 'booking.confirmed' && e.payload.locale).toBe('fr');
  });

  it.each([
    ['not JSON', Buffer.from('{oops')],
    ['unknown type', buf(event('booking.deleted'))],
    ['bad event id', buf({ ...event('booking.confirmed'), eventId: '42' })],
    ['future version', buf({ ...event('booking.confirmed'), version: 2 })],
    ['bad e-mail', buf(event('booking.confirmed', { guestEmail: 'nope' }))],
    ['empty name', buf(event('booking.confirmed', { guestName: '' }))],
    ['bad kind', buf(event('booking.confirmed', { kind: 'car' }))],
    ['bad booking id', buf(event('booking.confirmed', { bookingId: '1' }))],
    ['float amount', buf(event('booking.confirmed', { total: 12.5 }))],
    ['bad date', buf(event('booking.confirmed', { checkIn: '10/02/2027' }))],
    ['unknown canceller', buf(event('booking.cancelled', { refundAmount: 0, cancelledBy: 'hacker' }))],
  ])('rejects %s', (_label, body) => {
    expect(() => parseEvent(body)).toThrow(InvalidEventError);
  });
});
