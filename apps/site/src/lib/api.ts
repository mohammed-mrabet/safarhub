import 'server-only';
import { headers } from 'next/headers';
import type { Locale } from './i18n';

export interface PropertySummary {
  id: string;
  slug: string;
  name: string;
  type: string;
  city: string;
  stars: number | null;
  amenities: string[];
  cancellationPolicy: string;
  fromPrice: number | null;
  totalPrice: number | null;
}

export interface RoomType {
  id: string;
  name: string;
  description: string;
  maxGuests: number;
  basePrice: number;
  available: number | null;
  totalPrice: number | null;
}

export interface PropertyDetails extends Omit<PropertySummary, 'fromPrice' | 'totalPrice'> {
  address: string;
  description: string;
  checkInTime: string;
  checkOutTime: string;
  touristTaxPerAdultNight: number;
  checkIn: string | null;
  checkOut: string | null;
  roomTypes: RoomType[];
  reviews?: ReviewBlock;
}

export interface Excursion {
  id: string;
  slug: string;
  title: string;
  city: string;
  durationHours: number;
  priceAdult: number;
  priceChild: number;
  includes: string[];
  cancellationPolicy: string;
  description?: string;
  meetingPoint?: string;
  departures?: { id: string; startsAt: string; seatsLeft: number; status: string }[];
  reviews?: ReviewBlock;
}

export interface PublicReview {
  id: string;
  author: string;
  rating: number;
  comment: string;
  locale: string;
  createdAt: string;
  reply: string | null;
}

export interface ReviewBlock {
  count: number;
  average: number | null;
  aspects: Record<string, { positive: number; negative: number; score: number }>;
  latest: PublicReview[];
}

export interface Destination {
  city: string;
  properties: number;
  excursions: number;
}

/** Server-side reads of the public catalogue, through the gateway (never cached: availability moves). */
async function get<T>(path: string, params: Record<string, string | undefined>, locale: Locale): Promise<T | null> {
  const gateway = process.env.GATEWAY_INTERNAL_URL ?? 'http://localhost:3000';
  const url = new URL(path, gateway);
  for (const [k, v] of Object.entries({ ...params, locale })) if (v) url.searchParams.set(k, v);
  // Pass the visitor's address on, so that the gateway's per-IP limits apply per
  // visitor and not to this server as a whole. The edge proxy in front of the
  // site must set X-Forwarded-For (it cannot be trusted from the browser).
  const forwardedFor = (await headers()).get('x-forwarded-for');
  const res = await fetch(url, { cache: 'no-store', headers: { Accept: 'application/json', ...(forwardedFor ? { 'X-Forwarded-For': forwardedFor } : {}) } });
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error(`Gateway answered ${res.status} for ${path}`);
  return (await res.json()) as T;
}

export const catalog = {
  destinations: (locale: Locale) => get<{ items: Destination[] }>('/api/public/destinations', {}, locale),
  properties: (locale: Locale, q: Record<string, string | undefined>) =>
    get<{ items: PropertySummary[]; total: number }>('/api/public/properties', q, locale),
  property: (locale: Locale, slug: string, q: Record<string, string | undefined>) =>
    get<PropertyDetails>(`/api/public/properties/${encodeURIComponent(slug)}`, q, locale),
  excursions: (locale: Locale, q: Record<string, string | undefined>) => get<{ items: Excursion[] }>('/api/public/excursions', q, locale),
  excursion: (locale: Locale, slug: string) => get<Excursion>(`/api/public/excursions/${encodeURIComponent(slug)}`, {}, locale),
};

/** Keeps only well-formed query values (dates YYYY-MM-DD, small integers, short words). */
export function cleanQuery(sp: Record<string, string | string[] | undefined>): Record<string, string | undefined> {
  const one = (k: string) => (typeof sp[k] === 'string' ? (sp[k] as string) : undefined);
  const date = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
  const guests = one('guests');
  return {
    city: one('city')?.slice(0, 80) || undefined,
    type: one('type')?.match(/^[a-z]{3,12}$/)?.[0],
    checkIn: date(one('checkIn')),
    checkOut: date(one('checkOut')),
    guests: guests && /^\d{1,2}$/.test(guests) ? guests : undefined,
  };
}
