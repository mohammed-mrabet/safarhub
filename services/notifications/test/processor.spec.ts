import { decide } from '../src/amqp.consumer';
import { parseEvent } from '../src/events';
import { escapeHtml, Mailer, OutgoingMail, templates } from '../src/mail';
import { EventProcessor, LiveNotification, LivePublisher, RecentIds } from '../src/processor';
import { buf, event, IDS } from './fixtures';

class FakeMailer implements Mailer {
  sent: OutgoingMail[] = [];
  failNext = 0;
  async send(mail: OutgoingMail) {
    if (this.failNext > 0) {
      this.failNext--;
      throw new Error('SMTP down');
    }
    this.sent.push(mail);
  }
}
class FakeLive implements LivePublisher {
  published: { rooms: string[]; n: LiveNotification }[] = [];
  publish(rooms: string[], n: LiveNotification) {
    this.published.push({ rooms, n });
  }
}

describe('EventProcessor', () => {
  let mailer: FakeMailer;
  let live: FakeLive;
  let processor: EventProcessor;
  beforeEach(() => {
    mailer = new FakeMailer();
    live = new FakeLive();
    processor = new EventProcessor(mailer, live);
  });

  it('confirmed booking: notifies the partner live and sends the voucher to the traveller', async () => {
    await processor.handle(parseEvent(buf(event('booking.confirmed'))));
    expect(live.published.map((p) => p.rooms)).toEqual([['org:org-riads', 'role:ADMIN'], ['user:cust-1']]);
    expect(live.published[0].n.message).toContain('SH-7K2M9QXA');
    expect(mailer.sent).toHaveLength(1);
    const mail = mailer.sent[0];
    expect(mail).toMatchObject({ to: 'salma@example.com', subject: 'Réservation confirmée SH-7K2M9QXA – Riad Bab Saffron — Chambre Safran' });
    expect(mail.text).toContain('Du mercredi 10 février 2027 au vendredi 12 février 2027');
    expect(mail.text).toMatch(/1[.\s\u202f]?700,00\s?MAD/); // Moroccan French groups thousands with a dot
  });

  it('writes to the traveller in their language, right-to-left in Arabic', async () => {
    await processor.handle(parseEvent(buf(event('booking.confirmed', { locale: 'ar' }))));
    expect(mailer.sent[0].subject).toContain('تأكيد الحجز');
    expect(mailer.sent[0].html).toContain('dir="rtl"');
    await processor.handle(parseEvent(buf(event('booking.confirmed', { locale: 'en', kind: 'excursion', checkIn: null, checkOut: null }, IDS.e2))));
    expect(mailer.sent[1].subject).toMatch(/^Booking confirmed/);
    expect(mailer.sent[1].text).toContain('Departure');
  });

  it('never puts the traveller e-mail in real-time notifications', async () => {
    await processor.handle(parseEvent(buf(event('booking.confirmed'))));
    expect(JSON.stringify(live.published)).not.toContain('salma@example.com');
  });

  it('cancellation: tells the traveller who cancelled and how much is refunded', async () => {
    await processor.handle(parseEvent(buf(event('booking.cancelled', { status: 'cancelled', refundAmount: 85000, reason: null, cancelledBy: 'traveller' }, IDS.e1))));
    expect(mailer.sent[0].text).toContain('Votre réservation a bien été annulée.');
    expect(mailer.sent[0].text).toMatch(/remboursement de 850,00\s?MAD/);
    await processor.handle(parseEvent(buf(event('booking.cancelled', { status: 'cancelled', refundAmount: 0, reason: 'Inondation', cancelledBy: 'partner' }, IDS.e2))));
    expect(mailer.sent[1].text).toContain("l'établissement a dû annuler votre réservation (motif : Inondation)");
    expect(mailer.sent[1].text).toContain('aucun remboursement');
    await processor.handle(parseEvent(buf(event('booking.cancelled', { status: 'cancelled', refundAmount: 0, reason: null, cancelledBy: 'traveller', paymentId: null }, IDS.e3))));
    expect(mailer.sent[2].text).not.toContain('rembours');
  });

  it('expired hold and status changes: live only, to the right people', async () => {
    await processor.handle(parseEvent(buf(event('booking.expired', { status: 'expired', paymentId: null }, IDS.e1))));
    await processor.handle(parseEvent(buf(event('booking.status_changed', { status: 'checked_in', from: 'confirmed', to: 'checked_in', changedBy: 'p1' }, IDS.e2))));
    expect(mailer.sent).toHaveLength(0);
    expect(live.published.map((p) => p.rooms)).toEqual([['user:cust-1'], ['org:org-riads', 'role:ADMIN']]);
    expect(live.published[1].n.message).toBe('SH-7K2M9QXA – Salma Bennani : Arrivé');
  });

  it('refund of a late payment: e-mails the traveller; refunds after a cancellation were already announced', async () => {
    const refund = (reason: string, id: string) => parseEvent(buf({
      eventId: id, type: 'payment.refunded', version: 1, occurredAt: '2027-01-15T09:30:00Z',
      payload: { paymentId: 'pay_1', bookingId: 'b', bookingReference: 'SH-7K2M9QXA', amount: 170000, currency: 'MAD', reason, customerEmail: 'salma@example.com', locale: 'en' },
    }));
    await processor.handle(refund('cancelled_by_traveller', IDS.e1));
    expect(mailer.sent).toHaveLength(0);
    await processor.handle(refund('booking_expired', IDS.e2));
    expect(mailer.sent[0].subject).toBe('Refund of your payment SH-7K2M9QXA');
    expect(mailer.sent[0].text).toContain('in full');
  });

  it('ignores a redelivered event (no second e-mail)', async () => {
    const e = parseEvent(buf(event('booking.confirmed')));
    expect(await processor.handle(e)).toBe(true);
    expect(await processor.handle(e)).toBe(false);
    expect(mailer.sent).toHaveLength(1);
  });

  it('a failed e-mail is retried on redelivery, not lost as a duplicate', async () => {
    const e = parseEvent(buf(event('booking.confirmed')));
    mailer.failNext = 1;
    await expect(processor.handle(e)).rejects.toThrow('SMTP down');
    await processor.handle(e);
    expect(mailer.sent).toHaveLength(1);
  });
});

describe('delivery policy', () => {
  const processorWith = (mailer: FakeMailer) => new EventProcessor(mailer, new FakeLive());

  it('acks processed events', async () => {
    expect(await decide(processorWith(new FakeMailer()), buf(event('booking.confirmed')), 0, 3)).toBe('ack');
  });
  it('dead-letters malformed events immediately', async () => {
    expect(await decide(processorWith(new FakeMailer()), Buffer.from('{bad'), 0, 3)).toBe('dead-letter');
  });
  it('retries transient failures, then dead-letters', async () => {
    const m = new FakeMailer();
    m.failNext = 10;
    expect(await decide(processorWith(m), buf(event('booking.confirmed')), 2, 3)).toBe('retry');
    expect(await decide(processorWith(m), buf(event('booking.confirmed')), 3, 3)).toBe('dead-letter');
  });
});

describe('mail safety', () => {
  const booking = (over: Record<string, unknown>) => parseEvent(buf(event('booking.confirmed', over))).payload as Parameters<typeof templates.bookingConfirmed>[0];

  it('escapes HTML coming from traveller input', () => {
    const t = templates.bookingConfirmed(booking({ guestName: '<img src=x onerror=alert(1)>' }));
    expect(t.html).not.toContain('<img');
    expect(t.html).toContain('&lt;img');
    expect(escapeHtml(`"'&`)).toBe('&quot;&#39;&amp;');
  });
  it('prevents header injection through the subject', () => {
    const t = templates.bookingConfirmed(booking({ title: 'Riad\r\nBcc: victim@example.com' }));
    expect(t.subject).not.toMatch(/[\r\n]/);
  });
  it('bounds the memory used for duplicate detection', () => {
    const ids = new RecentIds(2);
    ids.add('a');
    ids.add('b');
    ids.add('c');
    expect(ids.has('a')).toBe(false);
    expect(ids.has('c')).toBe(true);
  });
});
