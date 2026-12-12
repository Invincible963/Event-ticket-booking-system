import { useState, type FormEvent } from 'react';
import { api } from '../api/client';
import type { EventItem } from '../api/types';
import { formatDateTime, formatPrice } from '../lib/format';
import { maxTicketsPerBooking, validateTicketCount } from '../lib/eventStatus';
import { Modal } from './Modal';
import { Button, ErrorMessage, Field } from './ui';

interface BookDialogProps {
  event: EventItem;
  onClose: () => void;
  onBooked: () => void;
}

/** Lets the user pick a ticket count, shows the running total, and books via the API. */
export function BookDialog({ event, onClose, onBooked }: BookDialogProps) {
  const [value, setValue] = useState('1');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const validation = validateTicketCount(value, event.seatsAvailable);
  const total = validation === null ? formatPrice(event.price * Number(value)) : '—';

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (validation) return setError(validation);
    setBusy(true);
    setError(null);
    try {
      await api.book(event.id, Number(value));
      onBooked();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Booking failed. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`Book ${event.name}`} onClose={onClose}>
      <p className="text-sm text-ink-soft">
        {event.venue} · {formatDateTime(event.startsAt)}
      </p>
      <form onSubmit={submit} noValidate className="mt-5 space-y-4">
        <Field
          label="Number of tickets"
          type="number"
          inputMode="numeric"
          min={1}
          max={maxTicketsPerBooking(event.seatsAvailable)}
          step={1}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError(null);
          }}
          hint={`${event.seatsAvailable} available · ${formatPrice(event.price)} each`}
          data-autofocus
        />
        <div className="flex items-baseline justify-between rounded-2xl bg-paper-dark px-4 py-3">
          <span className="text-sm text-ink-soft">Total</span>
          <span className="font-display text-2xl font-semibold text-ink">{total}</span>
        </div>
        {error && <ErrorMessage>{error}</ErrorMessage>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? 'Booking…' : 'Confirm booking'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
