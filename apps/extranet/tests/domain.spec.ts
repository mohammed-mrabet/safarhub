import { describe, expect, it } from 'vitest';
import { addDays, grid, level, weekday } from '../src/domain/calendar';
import { money, priorities, toCentimes, when } from '../src/domain/format';

describe('rate calendar', () => {
  it('computes weekdays and pads the grid to start on Monday', () => {
    expect(weekday('2027-02-01')).toBe(1); // a Monday
    expect(weekday('2027-02-07')).toBe(7);
    expect(addDays('2027-02-27', 2)).toBe('2027-03-01');
    const cells = grid('2027-02-03', 3); // Wednesday
    expect(cells).toEqual([null, null, '2027-02-03', '2027-02-04', '2027-02-05']);
  });

  it('colours nights by occupancy', () => {
    expect(level({ allotment: 4, sold: 1, closed: false })).toBe('open');
    expect(level({ allotment: 4, sold: 3, closed: false })).toBe('high');
    expect(level({ allotment: 4, sold: 4, closed: false })).toBe('full');
    expect(level({ allotment: 0, sold: 0, closed: false })).toBe('full');
    expect(level({ allotment: 4, sold: 0, closed: true })).toBe('closed');
  });
});

describe('formatting', () => {
  it('reads prices typed in dirhams and shows centimes as MAD', () => {
    expect(toCentimes('850')).toBe(85000);
    expect(toCentimes(' 850,50 ')).toBe(85050);
    expect(toCentimes('1 200')).toBe(120000);
    expect(toCentimes('8.505')).toBeNull();
    expect(toCentimes('-5')).toBeNull();
    expect(money(85000).replace(/\s/g, ' ')).toMatch(/850,00 MAD/);
    expect(money(null)).toBe('—');
  });

  it('describes stays and excursions', () => {
    expect(when({ checkIn: '2027-02-10', checkOut: '2027-02-12', startsAt: 'x', nights: 2 })).toMatch(/→.*2 nuits/);
    expect(when({ checkIn: null, checkOut: null, startsAt: '2027-02-10T08:00:00Z', nights: 0 })).toMatch(/2027/);
  });
});

describe('review priorities', () => {
  it('puts the themes with the most complaints first, then the worst score', () => {
    expect(priorities({
      staff: { positive: 9, negative: 0, score: 0.8 },
      noise: { positive: 1, negative: 4, score: -0.4 },
      breakfast: { positive: 2, negative: 2, score: -0.1 },
      value: { positive: 0, negative: 2, score: -0.5 },
    })).toEqual(['noise', 'value', 'breakfast']);
  });
});
