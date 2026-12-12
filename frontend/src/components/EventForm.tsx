import { useState, type FormEvent } from 'react';
import { api } from '../api/client';
import type { EventInput, EventItem } from '../api/types';
import { fromLocalInput, toLocalInput } from '../lib/format';
import { CATEGORIES } from './EventFilters';
import { Modal } from './Modal';
import { Button, ErrorMessage, Field } from './ui';

interface EventFormProps {
  /** When provided the form edits this event; otherwise it creates a new one. */
  event?: EventItem;
  onClose: () => void;
  onSaved: () => void;
}

/** Validates the raw form strings, returning the API payload or an error message. */
export function toEventInput(f: { code: string; name: string; venue: string; category: string; startsAt: string; price: string; seats: string }): EventInput | string {
  if (!f.code.trim()) return 'Event code is required.';
  if (!f.name.trim()) return 'Name is required.';
  if (!f.venue.trim()) return 'Venue is required.';
  if (!f.startsAt || Number.isNaN(new Date(f.startsAt).getTime())) return 'Choose a valid date and time.';
  const price = Number(f.price);
  if (f.price === '' || !Number.isFinite(price) || price < 0) return 'Ticket price must be 0 or more.';
  const seats = Number(f.seats);
  if (f.seats === '' || !Number.isInteger(seats) || seats < 0) return 'Seats must be a whole number, 0 or more.';
  return {
    code: f.code.trim(),
    name: f.name.trim(),
    venue: f.venue.trim(),
    category: f.category,
    startsAt: fromLocalInput(f.startsAt),
    price,
    seatsAvailable: seats,
  };
}

/** Create / edit form for admins. Server-side errors (e.g. duplicate code) are shown inline. */
export function EventForm({ event, onClose, onSaved }: EventFormProps) {
  const [code, setCode] = useState(event?.code ?? '');
  const [name, setName] = useState(event?.name ?? '');
  const [venue, setVenue] = useState(event?.venue ?? '');
  const [category, setCategory] = useState(event?.category ?? CATEGORIES[0] ?? 'concert');
  const [startsAt, setStartsAt] = useState(event ? toLocalInput(event.startsAt) : '');
  const [price, setPrice] = useState(event ? String(event.price) : '');
  const [seats, setSeats] = useState(event ? String(event.seatsAvailable) : '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Keep an unusual existing category selectable when editing.
  const categories = CATEGORIES.includes(category) ? CATEGORIES : [...CATEGORIES, category];

  async function submit(e: FormEvent) {
    e.preventDefault();
    const input = toEventInput({ code, name, venue, category, startsAt, price, seats });
    if (typeof input === 'string') return setError(input);
    setBusy(true);
    setError(null);
    try {
      if (event) await api.updateEvent(event.id, input);
      else await api.createEvent(input);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the event.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={event ? 'Edit event' : 'Add event'} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <Field label="Event code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="e.g. JAZZ-001" hint="Must be unique." />
        <Field label="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <Field label="Venue" value={venue} onChange={(e) => setVenue(e.target.value)} />
        <div>
          <label htmlFor="event-category" className="mb-1 block text-sm font-medium text-ink">
            Category
          </label>
          <select
            id="event-category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full rounded-xl border-0 bg-white px-3 py-2.5 capitalize text-ink ring-1 ring-inset ring-ink/15 focus:outline-none focus:ring-2 focus:ring-accent"
          >
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <Field label="Date and time" type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Ticket price" type="number" min={0} step="0.01" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
          <Field label="Seats available" type="number" min={0} step={1} inputMode="numeric" value={seats} onChange={(e) => setSeats(e.target.value)} />
        </div>
        {error && <ErrorMessage>{error}</ErrorMessage>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Save event'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
