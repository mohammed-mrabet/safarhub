export type Role = 'ADMIN' | 'PARTNER' | 'CUSTOMER';

export interface User {
  id: string;
  email: string;
  fullName: string;
  roles: Role[];
  orgId: string | null;
}

export type BookingStatus = 'held' | 'confirmed' | 'checked_in' | 'completed' | 'cancelled' | 'expired' | 'no_show';
export type Transition = 'check_in' | 'check_out' | 'complete' | 'no_show' | 'cancel';

export interface Booking {
  id: string;
  reference: string;
  kind: 'stay' | 'excursion';
  status: BookingStatus;
  version: number;
  title: string;
  city: string | null;
  checkIn: string | null;
  checkOut: string | null;
  nights: number;
  startsAt: string;
  units: number;
  adults: number;
  children: number;
  guest: { name: string; email: string; phone: string | null };
  specialRequests: string | null;
  subtotal: number;
  touristTax: number;
  total: number;
  cancellationPolicy: string;
  paidAt: string | null;
  promoCode: string | null;
  discount: number;
  refundAmount: number | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
  property: { id: string; slug: string; name: string } | null;
  allowedTransitions: Transition[];
}

export interface Page<T> {
  items: T[];
  page: number;
  size: number;
  total: number;
}

export interface RoomType {
  id: string;
  name: Record<string, string>;
  description: Record<string, string>;
  maxGuests: number;
  totalUnits: number;
  basePrice: number;
  active: boolean;
}

export interface Property {
  id: string;
  slug: string;
  orgId: string;
  name: string;
  type: string;
  city: string;
  address: string;
  status: 'draft' | 'published' | 'archived';
  stars: number | null;
  amenities: string[];
  cancellationPolicy: string;
  touristTaxPerAdultNight: number;
  checkInTime: string;
  checkOutTime: string;
  descriptions: Record<string, string>;
  roomTypes: RoomType[];
}

export interface Night {
  date: string;
  price: number;
  allotment: number;
  sold: number;
  closed: boolean;
  available: number;
}

export interface Excursion {
  id: string;
  slug: string;
  orgId: string;
  title: string;
  titles: Record<string, string>;
  city: string;
  durationHours: number;
  priceAdult: number;
  priceChild: number;
  status: 'draft' | 'published' | 'archived';
}

export interface Departure {
  id: string;
  startsAt: string;
  seatsLeft: number;
  status: 'open' | 'cancelled';
  capacity: number;
  sold: number;
}

export interface Dashboard {
  today: string;
  arrivals: Booking[];
  departures: Booking[];
  revenueThisMonth: number;
  occupancyNext30Days: number | null;
  bookingsLast30DaysByStatus: Partial<Record<BookingStatus, number>>;
}

export interface LiveNotification {
  eventId: string;
  type: string;
  occurredAt: string;
  bookingId: string;
  reference: string;
  status: string;
  title: string;
  message: string;
}

export type Sentiment = 'positive' | 'negative' | 'mixed' | 'neutral';

export interface ReviewAnalysis {
  language: string;
  sentiment: number;
  label: Sentiment;
  aspects: Record<string, number>;
  evidence: Record<string, string[]>;
  model: string;
}

export interface PartnerReview {
  id: string;
  author: string;
  rating: number;
  comment: string;
  locale: string;
  createdAt: string;
  reply: string | null;
  repliedAt: string | null;
  status: 'published' | 'hidden';
  bookingReference: string;
  title: string;
  propertyId: string | null;
  analysis: ReviewAnalysis | null;
}

export interface ReviewInsights {
  count: number;
  average: number | null;
  aspects: Record<string, { positive: number; negative: number; score: number }>;
}

export interface PromoCode {
  id: string;
  code: string;
  orgId: string | null;
  percentOff: number;
  validFrom: string;
  validUntil: string;
  maxRedemptions: number;
  redemptions: number;
  minNights: number;
  active: boolean;
}
