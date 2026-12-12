import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BookDialog } from './BookDialog';
import { api, ApiError } from '../api/client';
import { makeEvent, renderApp, userSession } from '../test/utils';

vi.mock('../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/client')>()),
  api: { book: vi.fn() },
}));

const bookMock = vi.mocked(api.book);

/**
 * In this Vitest version a vi.fn() that returns a rejected promise is reported as an unhandled
 * rejection even when the caller handles it, so failures use a plain function instead.
 */
const failWith = (err: Error) => {
  (api as { book: unknown }).book = async () => {
    throw err;
  };
};

describe('BookDialog', () => {
  beforeEach(() => {
    bookMock.mockReset();
    (api as { book: unknown }).book = bookMock;
  });

  const open = (over = {}, onBooked = vi.fn(), onClose = vi.fn()) => {
    renderApp(<BookDialog event={makeEvent(over)} onClose={onClose} onBooked={onBooked} />, { session: userSession });
    return { onBooked, onClose };
  };

  it('is an accessible dialog titled with the event name', () => {
    open();
    expect(screen.getByRole('dialog', { name: /book jazz night/i })).toBeInTheDocument();
  });

  it('shows a live total that follows the ticket count', async () => {
    open();
    const input = screen.getByLabelText(/number of tickets/i);
    await userEvent.clear(input);
    await userEvent.type(input, '3');
    expect(screen.getByText('$76.50')).toBeInTheDocument();
  });

  it.each([
    ['0', /at least 1/i],
    ['2.5', /whole number/i],
    ['11', /only 10 seats left/i],
  ])('blocks submission of %s without calling the API', async (value, message) => {
    open();
    const input = screen.getByLabelText(/number of tickets/i);
    await userEvent.clear(input);
    await userEvent.type(input, value);
    await userEvent.click(screen.getByRole('button', { name: /confirm booking/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(bookMock).not.toHaveBeenCalled();
  });

  it('books the chosen number of tickets and reports success', async () => {
    bookMock.mockResolvedValue({ id: 1, userId: 2, eventId: 1, tickets: 2, totalPrice: 51, status: 'confirmed', bookedAt: '', cancelledAt: null });
    const { onBooked } = open();
    const input = screen.getByLabelText(/number of tickets/i);
    await userEvent.clear(input);
    await userEvent.type(input, '2');
    await userEvent.click(screen.getByRole('button', { name: /confirm booking/i }));
    await waitFor(() => expect(bookMock).toHaveBeenCalledWith(1, 2));
    await waitFor(() => expect(onBooked).toHaveBeenCalled());
  });

  it('shows the server error and stays open when booking fails', async () => {
    failWith(new ApiError(409, 'INSUFFICIENT_SEATS', 'Only 1 seat left; you asked for 2.'));
    const { onBooked, onClose } = open();
    await userEvent.click(screen.getByRole('button', { name: /confirm booking/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/only 1 seat left/i);
    expect(onBooked).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes on Escape', async () => {
    const { onClose } = open();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });
});
