import type { ReactElement } from 'react';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider, type Session } from '../auth/AuthContext';
import { ToastProvider } from '../components/Toast';
import type { EventItem, Booking } from '../api/types';

export const adminSession: Session = { token: 't-admin', user: { id: 1, name: 'Ada Admin', email: 'ada@example.com', role: 'admin' } };
export const userSession: Session = { token: 't-user', user: { id: 2, name: 'Uma User', email: 'uma@example.com', role: 'user' } };

/** Renders `ui` inside the router, auth and toast providers. */
export function renderApp(ui: ReactElement, opts: { route?: string; session?: Session | null } = {}) {
  return render(
    <MemoryRouter initialEntries={[opts.route ?? '/']}>
      <AuthProvider initialSession={opts.session ?? null}>
        <ToastProvider>{ui}</ToastProvider>
      </AuthProvider>
    </MemoryRouter>,
  );
}

export const makeEvent = (over: Partial<EventItem> = {}): EventItem => ({
  id: 1,
  code: 'EVT-1',
  name: 'Jazz Night',
  venue: 'Blue Hall',
  category: 'concert',
  startsAt: '2030-06-01T19:00:00.000Z',
  price: 25.5,
  seatsAvailable: 10,
  ...over,
});

export const makeBooking = (over: Partial<Booking> = {}): Booking => ({
  id: 7,
  userId: 2,
  eventId: 1,
  tickets: 2,
  totalPrice: 51,
  status: 'confirmed',
  bookedAt: '2030-01-01T00:00:00.000Z',
  cancelledAt: null,
  canCancel: true,
  event: { id: 1, code: 'EVT-1', name: 'Jazz Night', venue: 'Blue Hall', category: 'concert', startsAt: '2030-06-01T19:00:00.000Z', price: 25.5 },
  ...over,
});
