import { describe, expect, it } from 'vitest';
import { getBookability, maxTicketsPerBooking, validateTicketCount } from './eventStatus';

const event = (over: Partial<{ startsAt: string; seatsAvailable: number }> = {}) => ({
  startsAt: '2030-06-01T19:00:00.000Z',
  seatsAvailable: 10,
  ...over,
});
const before = new Date('2030-01-01T00:00:00.000Z');

describe('getBookability', () => {
  it('is available for an upcoming event with seats', () => {
    expect(getBookability(event(), before)).toEqual({ canBook: true });
  });

  it('is disabled with reason "sold-out" when no seats remain', () => {
    expect(getBookability(event({ seatsAvailable: 0 }), before)).toEqual({ canBook: false, reason: 'sold-out' });
  });

  it('is disabled with reason "started" once the start time is reached', () => {
    const at = new Date('2030-06-01T19:00:00.000Z');
    expect(getBookability(event(), at)).toEqual({ canBook: false, reason: 'started' });
  });

  it('prefers "started" over "sold-out" when both apply', () => {
    expect(getBookability(event({ seatsAvailable: 0 }), new Date('2031-01-01T00:00:00Z'))).toEqual({ canBook: false, reason: 'started' });
  });
});

describe('validateTicketCount', () => {
  it.each([
    ['', 'Enter the number of tickets.'],
    ['0', 'Choose at least 1 ticket.'],
    ['-2', 'Choose at least 1 ticket.'],
    ['1.5', 'Tickets must be a whole number.'],
    ['abc', 'Tickets must be a whole number.'],
    ['11', 'Only 10 seats left.'],
  ])('rejects %j', (input, message) => {
    expect(validateTicketCount(input, 10)).toBe(message);
  });

  it('accepts a valid whole number within the seats left', () => {
    expect(validateTicketCount('3', 10)).toBeNull();
    expect(validateTicketCount('10', 10)).toBeNull();
  });
});

describe('maxTicketsPerBooking', () => {
  it('caps the stepper at the seats remaining', () => {
    expect(maxTicketsPerBooking(4)).toBe(4);
    expect(maxTicketsPerBooking(0)).toBe(0);
  });
});
