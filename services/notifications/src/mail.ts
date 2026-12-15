import { createTransport, Transporter } from 'nodemailer';

export interface OutgoingMail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  send(mail: OutgoingMail): Promise<void>;
}

export const MAILER = Symbol('MAILER');

export class SmtpMailer implements Mailer {
  private readonly transport: Transporter;

  constructor(
    smtpUrl: string,
    private readonly from: string,
  ) {
    this.transport = createTransport(smtpUrl);
  }

  async send(mail: OutgoingMail): Promise<void> {
    await this.transport.sendMail({ from: this.from, ...mail });
  }
}

/** Every value from an event is escaped: guest names are user input. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Strips CR/LF so a crafted job title cannot inject extra mail headers into the subject. */
export function oneLine(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

import type { BookingRef, Locale } from './events';

function layout(paragraphs: string[], locale: Locale): { text: string; html: string } {
  const dir = locale === 'ar' ? 'rtl' : 'ltr';
  return {
    text: paragraphs.join('\n\n'),
    html: `<!doctype html><html lang="${locale}" dir="${dir}"><body style="font-family:Arial,sans-serif;line-height:1.6">${paragraphs
      .map((p) => `<p>${escapeHtml(p)}</p>`)
      .join('')}</body></html>`,
  };
}

const INTL: Record<Locale, string> = { fr: 'fr-MA', en: 'en-GB', ar: 'ar-MA' };

/** Amounts are integers in centimes. Paid in MAD. */
export function money(centimes: number, currency: string, locale: Locale): string {
  return new Intl.NumberFormat(INTL[locale], { style: 'currency', currency }).format(centimes / 100);
}

function date(iso: string, locale: Locale, withTime: boolean): string {
  const value = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00Z`) : new Date(iso);
  return new Intl.DateTimeFormat(INTL[locale], {
    dateStyle: 'full',
    ...(withTime ? { timeStyle: 'short' } : {}),
    timeZone: 'Africa/Casablanca',
  }).format(value);
}

const T = {
  fr: {
    hello: (n: string) => `Bonjour ${n},`,
    confirmedSubject: (ref: string, title: string) => `Réservation confirmée ${ref} – ${title}`,
    confirmed: 'Votre réservation est confirmée. Présentez ce message ou votre référence à votre arrivée.',
    reference: 'Référence', what: 'Réservation', stay: (a: string, b: string) => `Du ${a} au ${b}`, start: 'Départ',
    travellers: (a: number, c: number) => `${a} adulte(s)${c ? `, ${c} enfant(s)` : ''}`, paid: 'Montant payé',
    cancelledSubject: (ref: string) => `Réservation annulée ${ref}`,
    cancelledByYou: 'Votre réservation a bien été annulée.',
    cancelledByPartner: (r: string | null) => `Nous sommes désolés : l'établissement a dû annuler votre réservation${r ? ` (motif : ${r})` : ''}.`,
    refund: (m: string) => `Un remboursement de ${m} est en cours sur la carte utilisée. Selon votre banque, il apparaît sous 5 à 10 jours.`,
    noRefund: 'Selon les conditions d\'annulation de votre réservation, aucun remboursement n\'est dû.',
    refundSubject: (ref: string) => `Remboursement de votre paiement ${ref}`,
    lateRefund: (m: string) => `Votre paiement est arrivé après l'expiration de votre réservation : la chambre ou la place n'était plus réservée pour vous. Nous vous remboursons intégralement ${m}.`,
    sign: 'L\'équipe SafarHub',
  },
  en: {
    hello: (n: string) => `Hello ${n},`,
    confirmedSubject: (ref: string, title: string) => `Booking confirmed ${ref} – ${title}`,
    confirmed: 'Your booking is confirmed. Show this message or your reference on arrival.',
    reference: 'Reference', what: 'Booking', stay: (a: string, b: string) => `From ${a} to ${b}`, start: 'Departure',
    travellers: (a: number, c: number) => `${a} adult(s)${c ? `, ${c} child(ren)` : ''}`, paid: 'Amount paid',
    cancelledSubject: (ref: string) => `Booking cancelled ${ref}`,
    cancelledByYou: 'Your booking has been cancelled.',
    cancelledByPartner: (r: string | null) => `We are sorry: the host had to cancel your booking${r ? ` (reason: ${r})` : ''}.`,
    refund: (m: string) => `A refund of ${m} is on its way to the card you used. Depending on your bank, it shows within 5 to 10 days.`,
    noRefund: 'Under the cancellation terms of your booking, no refund is due.',
    refundSubject: (ref: string) => `Refund of your payment ${ref}`,
    lateRefund: (m: string) => `Your payment arrived after your booking had expired: the room or seat was no longer held for you. We are refunding ${m} in full.`,
    sign: 'The SafarHub team',
  },
  ar: {
    hello: (n: string) => `مرحبًا ${n}،`,
    confirmedSubject: (ref: string, title: string) => `تأكيد الحجز ${ref} – ${title}`,
    confirmed: 'تم تأكيد حجزك. يرجى تقديم هذه الرسالة أو مرجع الحجز عند الوصول.',
    reference: 'المرجع', what: 'الحجز', stay: (a: string, b: string) => `من ${a} إلى ${b}`, start: 'الانطلاق',
    travellers: (a: number, c: number) => `البالغون: ${a}${c ? `، الأطفال: ${c}` : ''}`, paid: 'المبلغ المدفوع',
    cancelledSubject: (ref: string) => `إلغاء الحجز ${ref}`,
    cancelledByYou: 'تم إلغاء حجزك.',
    cancelledByPartner: (r: string | null) => `نعتذر: اضطرت المؤسسة إلى إلغاء حجزك${r ? ` (السبب: ${r})` : ''}.`,
    refund: (m: string) => `يجري استرداد مبلغ ${m} إلى البطاقة المستعملة، ويظهر خلال 5 إلى 10 أيام حسب بنكك.`,
    noRefund: 'وفقًا لشروط إلغاء حجزك، لا يحق لك استرداد أي مبلغ.',
    refundSubject: (ref: string) => `استرداد مبلغ الدفع ${ref}`,
    lateRefund: (m: string) => `وصل دفعك بعد انتهاء صلاحية الحجز، فلم تعد الغرفة أو المقعد محجوزًا لك. سنعيد إليك المبلغ كاملًا: ${m}.`,
    sign: 'فريق SafarHub',
  },
} as const;

function details(b: BookingRef): string[] {
  const t = T[b.locale];
  const when = b.kind === 'stay' && b.checkIn && b.checkOut
    ? t.stay(date(b.checkIn, b.locale, false), date(b.checkOut, b.locale, false))
    : `${t.start} : ${date(b.startsAt, b.locale, true)}`;
  return [`${t.reference} : ${b.reference}`, `${t.what} : ${b.title}${b.city ? ` (${b.city})` : ''}`, when, t.travellers(b.adults, b.children)];
}

export const templates = {
  bookingConfirmed(b: BookingRef): Omit<OutgoingMail, 'to'> {
    const t = T[b.locale];
    return {
      subject: oneLine(t.confirmedSubject(b.reference, b.title)),
      ...layout([t.hello(b.guestName), t.confirmed, ...details(b), `${t.paid} : ${money(b.total, b.currency, b.locale)}`, t.sign], b.locale),
    };
  },
  bookingCancelled(b: BookingRef, refundAmount: number, cancelledBy: 'traveller' | 'partner', reason: string | null): Omit<OutgoingMail, 'to'> {
    const t = T[b.locale];
    const refund = b.paymentId ? (refundAmount > 0 ? t.refund(money(refundAmount, b.currency, b.locale)) : t.noRefund) : null;
    return {
      subject: oneLine(t.cancelledSubject(b.reference)),
      ...layout([
        t.hello(b.guestName),
        cancelledBy === 'partner' ? t.cancelledByPartner(reason) : t.cancelledByYou,
        ...details(b),
        ...(refund ? [refund] : []),
        t.sign,
      ], b.locale),
    };
  },
  lateRefund(reference: string, amount: number, currency: string, locale: Locale): Omit<OutgoingMail, 'to'> {
    const t = T[locale];
    return {
      subject: oneLine(t.refundSubject(reference)),
      ...layout([t.lateRefund(money(amount, currency, locale)), `${t.reference} : ${reference}`, t.sign], locale),
    };
  },
};
