import type { BookingStatus, Transition } from '../api/types';

const mad = new Intl.NumberFormat('fr-MA', { style: 'currency', currency: 'MAD' });

/** Amounts come from the API in centimes of MAD. */
export const money = (centimes: number | null | undefined) => (centimes == null ? '—' : mad.format(centimes / 100));

/** Parses "850" or "850,50" (dirhams typed by a person) into centimes. */
export function toCentimes(input: string): number | null {
  const normalized = input.trim().replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  return Math.round(Number(normalized) * 100);
}

export const STATUS: Record<BookingStatus, string> = {
  held: 'En attente de paiement',
  confirmed: 'Confirmée',
  checked_in: 'Arrivé',
  completed: 'Terminée',
  cancelled: 'Annulée',
  expired: 'Expirée',
  no_show: 'Non présenté',
};

export const TRANSITION: Record<Transition, string> = {
  check_in: 'Enregistrer l’arrivée',
  check_out: 'Enregistrer le départ',
  complete: 'Marquer comme effectuée',
  no_show: 'Non présenté',
  cancel: 'Annuler (remboursement intégral)',
};

export const POLICY: Record<string, string> = {
  flexible: 'Flexible (gratuite jusqu’à 48 h)',
  moderate: 'Modérée (7 jours / 50 % à 48 h)',
  non_refundable: 'Non remboursable',
};

const day = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const dateTime = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Casablanca' });

export const formatDay = (iso: string) => day.format(new Date(`${iso}T12:00:00Z`));
export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));

/** What a booking is about, in one line. */
export function when(b: { checkIn: string | null; checkOut: string | null; startsAt: string; nights: number }): string {
  return b.checkIn && b.checkOut ? `${formatDay(b.checkIn)} → ${formatDay(b.checkOut)} · ${b.nights} nuit${b.nights > 1 ? 's' : ''}` : formatDateTime(b.startsAt);
}

export const ASPECTS: Record<string, string> = {
  cleanliness: 'Propreté', staff: 'Accueil', breakfast: 'Petit-déjeuner', location: 'Emplacement', noise: 'Calme / bruit',
  value: 'Rapport qualité-prix', comfort: 'Confort', guide: 'Guide',
};

export const SENTIMENT: Record<string, string> = { positive: 'Positif', negative: 'Négatif', mixed: 'Mitigé', neutral: 'Neutre' };

/** Themes worth acting on first: most negative mentions, then lowest score. */
export function priorities(aspects: Record<string, { positive: number; negative: number; score: number }>): string[] {
  return Object.entries(aspects)
    .filter(([, a]) => a.negative > 0)
    .sort(([, a], [, b]) => b.negative - a.negative || a.score - b.score)
    .map(([name]) => name);
}
