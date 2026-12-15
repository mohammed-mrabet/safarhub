import { describe, expect, it } from 'vitest';
import { colon, dir, safeNext, t } from '../src/lib/i18n';
import { safeSegments } from '../src/lib/proxy';

describe('site helpers', () => {
  it('only redirects to paths of this site after sign-in', () => {
    expect(safeNext('/en/checkout?type=stay&checkIn=2027-02-10', 'fr')).toBe('/en/checkout?type=stay&checkIn=2027-02-10');
    expect(safeNext('https://evil.example', 'fr')).toBe('/fr');
    expect(safeNext('//evil.example/fr', 'ar')).toBe('/ar');
    expect(safeNext('/fr//evil.example', 'en')).toBe('/en');
    expect(safeNext('/\\evil.example', 'en')).toBe('/en');
  });

  it('never lets a proxied path climb out of its prefix', () => {
    expect(safeSegments(['bookings', 'abc'])).toBe('bookings/abc');
    expect(safeSegments(['..', 'internal'])).toBeNull();
    expect(safeSegments(['a', ''])).toBeNull();
    expect(safeSegments(['a b'])).toBe('a%20b');
  });

  it('writes Arabic right to left and follows each language typography', () => {
    expect(dir('ar')).toBe('rtl');
    expect(dir('fr')).toBe('ltr');
    expect(colon('fr')).toBe(' : ');
    expect(colon('en')).toBe(': ');
    expect(t('ar').nav.stays).toBe('الإقامات');
    expect(t('en').results(1)).toBe('1 stay available');
  });
});
