import type { Booking, BookingResult, EventInput, EventItem, SearchParams, User } from './types';

/** An error returned by the API using its `{ error: { code, message } }` envelope. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface SessionData {
  user: User;
  token: string;
}

const BASE = import.meta.env.VITE_API_URL ?? '';

let authToken: string | null = null;
let onUnauthorized: (() => void) | null = null;

/** The single place the bearer token is held for outgoing requests. */
export const setAuthToken = (token: string | null): void => {
  authToken = token;
};

/** Registers what to do when the API says our token is no longer valid (e.g. expired). */
export const setUnauthorizedHandler = (fn: (() => void) | null): void => {
  onUnauthorized = fn;
};

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}/api${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Could not reach the server. Check your connection and try again.');
  }

  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    // A 401 on an authenticated call means the session expired; auth endpoints use 401 for bad credentials.
    if (res.status === 401 && authToken && !path.startsWith('/auth/')) onUnauthorized?.();
    const err = (data as { error?: { code?: string; message?: string } } | null)?.error;
    throw new ApiError(res.status, err?.code ?? 'UNKNOWN', err?.message ?? `Request failed (${res.status}).`);
  }
  return data as T;
}

const toQuery = (params: SearchParams): string => {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) qs.set(k, v);
  const s = qs.toString();
  return s ? `?${s}` : '';
};

/** Typed client for the REST API. Components never call fetch directly. */
export const api = {
  register: (name: string, email: string, password: string) => request<SessionData>('POST', '/auth/register', { name, email, password }),
  login: (email: string, password: string) => request<SessionData>('POST', '/auth/login', { email, password }),

  searchEvents: (params: SearchParams = {}) => request<EventItem[]>('GET', `/events/search${toQuery(params)}`),
  createEvent: (input: EventInput) => request<EventItem>('POST', '/events', input),
  updateEvent: (id: number, input: EventInput) => request<EventItem>('PUT', `/events/${id}`, input),
  deleteEvent: (id: number) => request<void>('DELETE', `/events/${id}`),
  addSeats: (id: number, seats: number) => request<EventItem>('POST', `/events/${id}/add-seats`, { seats }),

  book: (eventId: number, tickets: number) => request<BookingResult>('POST', `/events/${eventId}/book`, { tickets }),
  myBookings: () => request<Booking[]>('GET', '/bookings/me'),
  cancelBooking: (id: number) => request<BookingResult>('POST', `/bookings/${id}/cancel`),
};
