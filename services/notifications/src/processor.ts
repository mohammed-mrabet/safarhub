import { Inject, Injectable, Logger } from '@nestjs/common';
import { BookingRef, DomainEvent } from './events';
import { Mailer, MAILER, templates } from './mail';
import { emailsSent } from './metrics';

/** A real-time message, without the traveller's contact details. */
export interface LiveNotification {
  eventId: string;
  type: DomainEvent['type'];
  occurredAt: string;
  bookingId: string;
  reference: string;
  status: string;
  title: string;
  message: string;
}

export interface LivePublisher {
  /** Rooms: `org:<orgId>` (partner staff), `role:ADMIN`, `user:<id>` (the traveller). */
  publish(rooms: string[], notification: LiveNotification): void;
}

export const LIVE_PUBLISHER = Symbol('LIVE_PUBLISHER');

const STATUS_LABEL: Record<string, string> = {
  confirmed: 'Confirmée', checked_in: 'Arrivé', completed: 'Terminée', no_show: 'Non présenté', cancelled: 'Annulée',
};

/**
 * Remembers recently processed event ids. RabbitMQ delivers at-least-once, so the
 * same event can arrive twice: it must not send the traveller two e-mails.
 */
export class RecentIds {
  private readonly ids = new Set<string>();

  constructor(private readonly capacity = 10_000) {}

  has(id: string): boolean {
    return this.ids.has(id);
  }

  add(id: string): void {
    if (this.ids.has(id)) return;
    this.ids.add(id);
    if (this.ids.size > this.capacity) {
      const oldest = this.ids.values().next().value as string;
      this.ids.delete(oldest);
    }
  }
}

@Injectable()
export class EventProcessor {
  private readonly logger = new Logger(EventProcessor.name);
  private readonly seen = new RecentIds();

  constructor(
    @Inject(MAILER) private readonly mailer: Mailer,
    @Inject(LIVE_PUBLISHER) private readonly live: LivePublisher,
  ) {}

  /** Returns false when the event was a duplicate and nothing was done. */
  async handle(event: DomainEvent): Promise<boolean> {
    if (this.seen.has(event.eventId)) {
      this.logger.debug(`Duplicate event ignored: ${event.eventId}`);
      return false;
    }
    switch (event.type) {
      case 'booking.confirmed': {
        const b = event.payload;
        this.notify(event, b, `Nouvelle réservation ${b.reference} – ${b.guestName}, ${b.title}`);
        await this.mailer.send({ to: b.guestEmail, ...templates.bookingConfirmed(b) });
        emailsSent.inc({ template: 'booking_confirmed' });
        break;
      }
      case 'booking.cancelled': {
        const b = event.payload;
        this.notify(event, b, `Réservation ${b.reference} annulée (${b.cancelledBy === 'partner' ? 'par l\'établissement' : 'par le voyageur'})`);
        await this.mailer.send({ to: b.guestEmail, ...templates.bookingCancelled(b, b.refundAmount, b.cancelledBy, b.reason) });
        emailsSent.inc({ template: 'booking_cancelled' });
        break;
      }
      case 'booking.expired':
        // Only the traveller's open checkout page cares: no e-mail, nothing for the partner.
        this.live.publish([`user:${event.payload.customerId}`], this.message(event, event.payload, 'Le délai de paiement est dépassé.'));
        break;
      case 'booking.status_changed': {
        const b = event.payload;
        this.live.publish([`org:${b.orgId}`, 'role:ADMIN'], this.message(event, b, `${b.reference} – ${b.guestName} : ${STATUS_LABEL[b.to] ?? b.to}`));
        break;
      }
      case 'payment.refunded': {
        const r = event.payload;
        // Cancellations already told the traveller about their refund; a refunded late payment did not.
        if (!r.reason.startsWith('cancelled_')) {
          await this.mailer.send({ to: r.customerEmail, ...templates.lateRefund(r.bookingReference, r.amount, r.currency, r.locale) });
          emailsSent.inc({ template: 'late_payment_refund' });
        }
        break;
      }
    }
    // Marked as done only after success: a failed e-mail is retried on redelivery.
    this.seen.add(event.eventId);
    return true;
  }

  private notify(event: DomainEvent, b: BookingRef, partnerMessage: string): void {
    this.live.publish([`org:${b.orgId}`, 'role:ADMIN'], this.message(event, b, partnerMessage));
    this.live.publish([`user:${b.customerId}`], this.message(event, b, partnerMessage));
  }

  private message(event: DomainEvent, b: BookingRef, message: string): LiveNotification {
    return {
      eventId: event.eventId, type: event.type, occurredAt: event.occurredAt,
      bookingId: b.bookingId, reference: b.reference, status: b.status, title: b.title, message,
    };
  }
}
