import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AdminPage } from './AdminPage';
import { api } from '../api/client';
import { adminSession, makeEvent, renderApp } from '../test/utils';

vi.mock('../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/client')>()),
  api: { searchEvents: vi.fn(), createEvent: vi.fn(), updateEvent: vi.fn(), deleteEvent: vi.fn(), addSeats: vi.fn() },
}));
const m = {
  list: vi.mocked(api.searchEvents),
  create: vi.mocked(api.createEvent),
  update: vi.mocked(api.updateEvent),
  remove: vi.mocked(api.deleteEvent),
  addSeats: vi.mocked(api.addSeats),
};

const event = makeEvent();

describe('AdminPage', () => {
  beforeEach(() => {
    Object.values(m).forEach((fn) => fn.mockReset());
    m.list.mockResolvedValue([event]);
  });

  it('lists events with their seats', async () => {
    renderApp(<AdminPage />, { session: adminSession });
    const row = await screen.findByRole('row', { name: /jazz night/i });
    expect(within(row).getByText('10')).toBeInTheDocument();
  });

  it('creates an event from the form and refreshes the list', async () => {
    m.create.mockResolvedValue(event);
    renderApp(<AdminPage />, { session: adminSession });
    await userEvent.click(await screen.findByRole('button', { name: /add event/i }));
    const dialog = screen.getByRole('dialog', { name: /add event/i });
    await userEvent.type(within(dialog).getByLabelText(/event code/i), 'NEW-1');
    await userEvent.type(within(dialog).getByLabelText(/^name/i), 'Gala');
    await userEvent.type(within(dialog).getByLabelText(/venue/i), 'Town Hall');
    await userEvent.type(within(dialog).getByLabelText(/date and time/i), '2030-08-01T20:00');
    await userEvent.type(within(dialog).getByLabelText(/ticket price/i), '30');
    await userEvent.type(within(dialog).getByLabelText(/seats/i), '50');
    await userEvent.click(within(dialog).getByRole('button', { name: /save event/i }));
    await waitFor(() =>
      expect(m.create).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'NEW-1', name: 'Gala', venue: 'Town Hall', category: 'concert', price: 30, seatsAvailable: 50 }),
      ),
    );
    expect(m.list.mock.calls.length).toBeGreaterThan(1);
  });

  it('shows the server error (duplicate code) inside the form', async () => {
    const { ApiError } = await import('../api/client');
    (api as { createEvent: unknown }).createEvent = async () => {
      throw new ApiError(409, 'DUPLICATE_EVENT_CODE', 'An event with code "NEW-1" already exists.');
    };
    renderApp(<AdminPage />, { session: adminSession });
    await userEvent.click(await screen.findByRole('button', { name: /add event/i }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/event code/i), 'NEW-1');
    await userEvent.type(within(dialog).getByLabelText(/^name/i), 'Gala');
    await userEvent.type(within(dialog).getByLabelText(/venue/i), 'Town Hall');
    await userEvent.type(within(dialog).getByLabelText(/date and time/i), '2030-08-01T20:00');
    await userEvent.type(within(dialog).getByLabelText(/ticket price/i), '30');
    await userEvent.type(within(dialog).getByLabelText(/seats/i), '50');
    await userEvent.click(within(dialog).getByRole('button', { name: /save event/i }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/already exists/i);
    (api as { createEvent: unknown }).createEvent = m.create;
  });

  it('prefills the form when editing and saves changes', async () => {
    m.update.mockResolvedValue(event);
    renderApp(<AdminPage />, { session: adminSession });
    await userEvent.click(await screen.findByRole('button', { name: /edit jazz night/i }));
    const dialog = screen.getByRole('dialog', { name: /edit event/i });
    expect(within(dialog).getByLabelText(/event code/i)).toHaveValue('EVT-1');
    const name = within(dialog).getByLabelText(/^name/i);
    await userEvent.clear(name);
    await userEvent.type(name, 'Jazz Night II');
    await userEvent.click(within(dialog).getByRole('button', { name: /save event/i }));
    await waitFor(() => expect(m.update).toHaveBeenCalledWith(1, expect.objectContaining({ name: 'Jazz Night II', code: 'EVT-1' })));
  });

  it('asks before deleting and deletes on confirmation', async () => {
    m.remove.mockResolvedValue(undefined);
    renderApp(<AdminPage />, { session: adminSession });
    await userEvent.click(await screen.findByRole('button', { name: /delete jazz night/i }));
    expect(m.remove).not.toHaveBeenCalled();
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /yes, delete/i }));
    await waitFor(() => expect(m.remove).toHaveBeenCalledWith(1));
  });

  it('adds seats to an event', async () => {
    m.addSeats.mockResolvedValue(event);
    renderApp(<AdminPage />, { session: adminSession });
    await userEvent.click(await screen.findByRole('button', { name: /add seats to jazz night/i }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/seats to add/i), '25');
    await userEvent.click(within(dialog).getByRole('button', { name: /add seats$/i }));
    await waitFor(() => expect(m.addSeats).toHaveBeenCalledWith(1, 25));
  });

  it('rejects a non-positive seat count without calling the API', async () => {
    renderApp(<AdminPage />, { session: adminSession });
    await userEvent.click(await screen.findByRole('button', { name: /add seats to jazz night/i }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/seats to add/i), '0');
    await userEvent.click(within(dialog).getByRole('button', { name: /add seats$/i }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/at least 1/i);
    expect(m.addSeats).not.toHaveBeenCalled();
  });
});
