export const IDS = {
  e1: '0b6f7c1e-1d2a-4c3b-9a8e-1f2e3d4c5b6a',
  e2: '1c7a8d2f-2e3b-4d4c-8b9f-2a3b4c5d6e7f',
  e3: '2d8b9e3a-3f4c-4e5d-9c0a-3b4c5d6e7f8a',
};

export const BOOKING = {
  bookingId: '01a27000-0000-7000-8000-000000000001',
  reference: 'SH-7K2M9QXA',
  kind: 'stay',
  status: 'confirmed',
  orgId: 'org-riads',
  customerId: 'cust-1',
  guestName: 'Salma Bennani',
  guestEmail: 'salma@example.com',
  locale: 'fr',
  title: 'Riad Bab Saffron — Chambre Safran',
  city: 'Marrakech',
  checkIn: '2027-02-10',
  checkOut: '2027-02-12',
  startsAt: '2027-02-10T13:00:00+00:00',
  adults: 2,
  children: 0,
  total: 170000,
  currency: 'MAD',
  paymentId: 'pay_1',
};

export function event(type: string, extra: Record<string, unknown> = {}, eventId = IDS.e1) {
  return { eventId, type, version: 1, occurredAt: '2027-01-15T09:30:00Z', payload: { ...BOOKING, ...extra } };
}

export const buf = (o: unknown) => Buffer.from(JSON.stringify(o));
