import { describe, expect, it } from 'vitest';
import { categoryTone, formatDateTime, formatPrice, fromLocalInput, toLocalInput } from './format';

describe('formatPrice', () => {
  it('formats with two decimals and a currency symbol', () => {
    expect(formatPrice(25.5)).toBe('$25.50');
    expect(formatPrice(0)).toBe('Free');
  });
});

describe('formatDateTime', () => {
  it('renders a human readable date and time', () => {
    expect(formatDateTime('2030-06-01T19:00:00.000Z', 'UTC')).toMatch(/Jun/);
    expect(formatDateTime('2030-06-01T19:00:00.000Z', 'UTC')).toMatch(/2030/);
  });
});

describe('local datetime input conversion', () => {
  it('round-trips an ISO instant through a datetime-local value', () => {
    const iso = '2030-06-01T19:30:00.000Z';
    expect(fromLocalInput(toLocalInput(iso))).toBe(iso);
  });
});

describe('categoryTone', () => {
  it('gives known categories a stable style and falls back for unknown ones', () => {
    expect(categoryTone('concert')).not.toEqual(categoryTone('sports'));
    expect(categoryTone('something-new')).toBeTruthy();
  });
});
