import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BookingsPage } from './BookingsPage';
import { api } from '../api/client';
import { makeBooking, renderApp, userSession } from '../test/utils';

vi.mock('../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/client')>()),
  api: { myBookings: vi.fn(), cancelBooking: vi.fn() },
}));
const myBookings = vi.mocked(api.myBookings);
const cancelBooking = vi.mocked(api.cancelBooking);

describe('BookingsPage', () => {
  beforeEach(() => {
    myBookings.mockReset();
    cancelBooking.mockReset();
  });

  it('shows an empty state when there are no bookings', async () => {
    myBookings.mockResolvedValue([]);
    renderApp(<BookingsPage />, { session: userSession });
    expect(await screen.findByText(/no bookings yet/i)).toBeInTheDocument();
  });

  it('lists bookings with tickets, total and status', async () => {
    myBookings.mockResolvedValue([makeBooking()]);
    renderApp(<BookingsPage />, { session: userSession });
    expect(await screen.findByText('Jazz Night')).toBeInTheDocument();
    expect(screen.getByText('$51.00')).toBeInTheDocument();
    expect(screen.getByText(/confirmed/i)).toBeInTheDocument();
  });

  it('offers Cancel only on bookings that can still be cancelled', async () => {
    myBookings.mockResolvedValue([
      makeBooking({ id: 1 }),
      makeBooking({ id: 2, canCancel: false }),
      makeBooking({ id: 3, status: 'cancelled', canCancel: false, cancelledAt: '2030-01-02T00:00:00.000Z' }),
    ]);
    renderApp(<BookingsPage />, { session: userSession });
    await screen.findAllByText('Jazz Night');
    expect(screen.getAllByRole('button', { name: /^cancel booking/i })).toHaveLength(1);
    expect(screen.getByText(/^cancelled$/i)).toBeInTheDocument();
  });

  it('asks for confirmation, cancels, and refreshes the list', async () => {
    myBookings.mockResolvedValueOnce([makeBooking()]).mockResolvedValueOnce([makeBooking({ status: 'cancelled', canCancel: false })]);
    cancelBooking.mockResolvedValue(makeBooking({ status: 'cancelled' }));
    renderApp(<BookingsPage />, { session: userSession });
    await userEvent.click(await screen.findByRole('button', { name: /^cancel booking/i }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /yes, cancel/i }));
    await waitFor(() => expect(cancelBooking).toHaveBeenCalledWith(7));
    await waitFor(() => expect(screen.queryByRole('button', { name: /^cancel booking/i })).not.toBeInTheDocument());
  });

  it('shows an error if loading fails', async () => {
    myBookings.mockRejectedValue(new Error('network down'));
    renderApp(<BookingsPage />, { session: userSession });
    expect(await screen.findByRole('alert')).toHaveTextContent(/network down/i);
  });
});
