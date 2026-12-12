import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EventsPage } from './EventsPage';
import { api } from '../api/client';
import { makeEvent, renderApp, userSession } from '../test/utils';

vi.mock('../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/client')>()),
  api: { searchEvents: vi.fn(), book: vi.fn() },
}));
const searchEvents = vi.mocked(api.searchEvents);
const book = vi.mocked(api.book);

const jazz = makeEvent({ id: 1, name: 'Jazz Night' });
const summit = makeEvent({ id: 2, code: 'T-1', name: 'Tech Summit', category: 'conference', venue: 'Convention Centre', price: 150 });

describe('EventsPage', () => {
  beforeEach(() => {
    searchEvents.mockReset();
    book.mockReset();
    searchEvents.mockResolvedValue([jazz, summit]);
  });

  it('lists upcoming events', async () => {
    renderApp(<EventsPage now={new Date('2030-01-01T00:00:00Z')} />, { session: userSession });
    expect(await screen.findByRole('heading', { name: 'Jazz Night' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Tech Summit' })).toBeInTheDocument();
  });

  it('shows an empty state when nothing matches', async () => {
    searchEvents.mockResolvedValue([]);
    renderApp(<EventsPage now={new Date('2030-01-01T00:00:00Z')} />, { session: userSession });
    expect(await screen.findByText(/no events found/i)).toBeInTheDocument();
  });

  it('passes the chosen filters to the search API', async () => {
    renderApp(<EventsPage now={new Date('2030-01-01T00:00:00Z')} />, { session: userSession });
    await screen.findByRole('heading', { name: 'Jazz Night' });
    await userEvent.type(screen.getByLabelText(/search/i), 'summit');
    await userEvent.selectOptions(screen.getByLabelText(/category/i), 'conference');
    await userEvent.type(screen.getByLabelText(/max price/i), '200');
    await waitFor(() =>
      expect(searchEvents).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'summit', category: 'conference', maxPrice: '200' })),
    );
  });

  it('clears filters', async () => {
    renderApp(<EventsPage now={new Date('2030-01-01T00:00:00Z')} />, { session: userSession });
    await screen.findByRole('heading', { name: 'Jazz Night' });
    await userEvent.type(screen.getByLabelText(/search/i), 'summit');
    await userEvent.click(screen.getByRole('button', { name: /clear filters/i }));
    expect(screen.getByLabelText(/search/i)).toHaveValue('');
  });

  it('shows an error with a retry when loading fails', async () => {
    searchEvents.mockImplementationOnce(() => {
      throw new Error('Could not reach the server.');
    });
    renderApp(<EventsPage now={new Date('2030-01-01T00:00:00Z')} />, { session: userSession });
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not reach the server/i);
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByRole('heading', { name: 'Jazz Night' })).toBeInTheDocument();
  });

  it('opens the booking dialog, books, confirms and refreshes the list', async () => {
    book.mockResolvedValue({ id: 1, userId: 2, eventId: 1, tickets: 1, totalPrice: 25.5, status: 'confirmed', bookedAt: '', cancelledAt: null });
    renderApp(<EventsPage now={new Date('2030-01-01T00:00:00Z')} />, { session: userSession });
    await userEvent.click(await screen.findByRole('button', { name: 'Book Jazz Night' }));
    expect(screen.getByRole('dialog', { name: /book jazz night/i })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /confirm booking/i }));
    await waitFor(() => expect(book).toHaveBeenCalledWith(1, 1));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText(/booking confirmed/i)).toBeInTheDocument();
    expect(searchEvents.mock.calls.length).toBeGreaterThan(1);
  });

  it('does not open the dialog for a sold-out event', async () => {
    searchEvents.mockResolvedValue([makeEvent({ seatsAvailable: 0 })]);
    renderApp(<EventsPage now={new Date('2030-01-01T00:00:00Z')} />, { session: userSession });
    const button = await screen.findByRole('button', { name: 'Book Jazz Night' });
    expect(button).toBeDisabled();
  });
});
