import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '../api/client';
import type { EventItem } from '../api/types';
import { EventForm } from '../components/EventForm';
import { Modal } from '../components/Modal';
import { useToast } from '../components/Toast';
import { Button, ErrorMessage, Field, Spinner } from '../components/ui';
import { categoryTone, formatDateTime, formatPrice } from '../lib/format';

type Dialog = { kind: 'create' } | { kind: 'edit'; event: EventItem } | { kind: 'delete'; event: EventItem } | { kind: 'seats'; event: EventItem } | null;

/** Admin panel: create, edit and delete events, and add seats. */
export function AdminPage() {
  const { notify } = useToast();
  const [events, setEvents] = useState<EventItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);

  const load = useCallback(async () => {
    try {
      setEvents(await api.searchEvents());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load events.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const done = (message: string) => {
    setDialog(null);
    notify(message);
    void load();
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl font-semibold text-ink">Manage events</h1>
          <p className="mt-1 text-ink-soft">Add, edit and remove upcoming events, or top up their seats.</p>
        </div>
        <Button onClick={() => setDialog({ kind: 'create' })}>Add event</Button>
      </div>

      <div className="mt-8">
        {error && <ErrorMessage>{error}</ErrorMessage>}
        {!events && !error && <Spinner label="Loading events" />}
        {events?.length === 0 && (
          <div className="rounded-3xl bg-white p-10 text-center shadow-ticket">
            <p className="font-display text-2xl text-ink">No upcoming events</p>
            <p className="mt-1 text-ink-soft">Use “Add event” to create the first one.</p>
          </div>
        )}
        {events && events.length > 0 && (
          <div className="overflow-x-auto rounded-3xl bg-white shadow-ticket">
            <table className="w-full min-w-[720px] text-left text-sm">
              <caption className="sr-only">Upcoming events</caption>
              <thead className="border-b border-ink/10 text-xs uppercase tracking-wide text-ink-faint">
                <tr>
                  <th scope="col" className="px-4 py-3">Event</th>
                  <th scope="col" className="px-4 py-3">Date</th>
                  <th scope="col" className="px-4 py-3">Price</th>
                  <th scope="col" className="px-4 py-3">Seats</th>
                  <th scope="col" className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/5">
                {events.map((e) => (
                  <tr key={e.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-ink">{e.name}</p>
                      <p className="text-ink-soft">
                        {e.venue} ·{' '}
                        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold capitalize ${categoryTone(e.category)}`}>{e.category}</span> ·{' '}
                        <span className="uppercase text-ink-faint">{e.code}</span>
                      </p>
                    </td>
                    <td className="px-4 py-3 text-ink-soft">{formatDateTime(e.startsAt)}</td>
                    <td className="px-4 py-3 text-ink-soft">{formatPrice(e.price)}</td>
                    <td className="px-4 py-3 font-semibold text-ink">{e.seatsAvailable}</td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-2">
                        <Button variant="secondary" onClick={() => setDialog({ kind: 'seats', event: e })} aria-label={`Add seats to ${e.name}`}>
                          + Seats
                        </Button>
                        <Button variant="secondary" onClick={() => setDialog({ kind: 'edit', event: e })} aria-label={`Edit ${e.name}`}>
                          Edit
                        </Button>
                        <Button variant="danger" onClick={() => setDialog({ kind: 'delete', event: e })} aria-label={`Delete ${e.name}`}>
                          Delete
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {dialog?.kind === 'create' && <EventForm onClose={() => setDialog(null)} onSaved={() => done('Event created.')} />}
      {dialog?.kind === 'edit' && <EventForm event={dialog.event} onClose={() => setDialog(null)} onSaved={() => done('Event updated.')} />}
      {dialog?.kind === 'seats' && <AddSeatsDialog event={dialog.event} onClose={() => setDialog(null)} onSaved={() => done('Seats added.')} />}
      {dialog?.kind === 'delete' && (
        <DeleteDialog
          event={dialog.event}
          onClose={() => setDialog(null)}
          onDeleted={() => done('Event deleted.')}
          onFailed={(message) => {
            setDialog(null);
            notify(message, 'error');
          }}
        />
      )}
    </main>
  );
}

function AddSeatsDialog({ event, onClose, onSaved }: { event: EventItem; onClose: () => void; onSaved: () => void }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const seats = Number(value);
    if (value === '' || !Number.isInteger(seats)) return setError('Enter a whole number of seats.');
    if (seats < 1) return setError('Add at least 1 seat.');
    setBusy(true);
    setError(null);
    try {
      await api.addSeats(event.id, seats);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add seats.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Add seats" onClose={onClose}>
      <p className="text-sm text-ink-soft">
        {event.name} currently has <strong>{event.seatsAvailable}</strong> seats available.
      </p>
      <form onSubmit={submit} noValidate className="mt-4 space-y-4">
        <Field label="Seats to add" type="number" min={1} step={1} inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} />
        {error && <ErrorMessage>{error}</ErrorMessage>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            Add seats
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function DeleteDialog({ event, onClose, onDeleted, onFailed }: { event: EventItem; onClose: () => void; onDeleted: () => void; onFailed: (message: string) => void }) {
  const [busy, setBusy] = useState(false);

  async function confirm() {
    setBusy(true);
    try {
      await api.deleteEvent(event.id);
      onDeleted();
    } catch (err) {
      onFailed(err instanceof Error ? err.message : 'Could not delete the event.');
    }
  }

  return (
    <Modal title="Delete this event?" onClose={onClose}>
      <p className="text-ink-soft">
        <strong>{event.name}</strong> will be removed permanently. Events that still have confirmed bookings cannot be deleted.
      </p>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Keep event
        </Button>
        <Button variant="danger" onClick={confirm} disabled={busy}>
          Yes, delete event
        </Button>
      </div>
    </Modal>
  );
}
