export type UnbookableReason = 'sold-out' | 'started';

export type Bookability = { canBook: true } | { canBook: false; reason: UnbookableReason };

/**
 * Whether an event can be booked right now. Mirrors the server rules
 * (the server stays the source of truth; this only drives the UI).
 */
export function getBookability(event: { startsAt: string; seatsAvailable: number }, now: Date): Bookability {
  if (new Date(event.startsAt).getTime() <= now.getTime()) return { canBook: false, reason: 'started' };
  if (event.seatsAvailable <= 0) return { canBook: false, reason: 'sold-out' };
  return { canBook: true };
}

/** Returns an error message for an invalid ticket count, or null when it is acceptable. */
export function validateTicketCount(raw: string, seatsAvailable: number): string | null {
  const text = raw.trim();
  if (text === '') return 'Enter the number of tickets.';
  const n = Number(text);
  if (!Number.isFinite(n) || !Number.isInteger(n)) return 'Tickets must be a whole number.';
  if (n < 1) return 'Choose at least 1 ticket.';
  if (n > seatsAvailable) return `Only ${seatsAvailable} seat${seatsAvailable === 1 ? '' : 's'} left.`;
  return null;
}

/** Upper bound for the ticket stepper. */
export const maxTicketsPerBooking = (seatsAvailable: number): number => Math.max(0, seatsAvailable);
