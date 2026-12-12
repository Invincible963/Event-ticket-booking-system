import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import type { Booking } from '../api/types';
import { Modal } from '../components/Modal';
import { useToast } from '../components/Toast';
import { Button, ErrorMessage, Spinner } from '../components/ui';
import { categoryTone, formatDateTime, formatPrice } from '../lib/format';

export function BookingsPage() {
  const { notify } = useToast();
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Booking | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setBookings(await api.myBookings());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your bookings.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function confirmCancel() {
    if (!pending) return;
    setBusy(true);
    try {
      await api.cancelBooking(pending.id);
      notify('Booking cancelled. Your tickets were released.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not cancel the booking.', 'error');
    } finally {
      setPending(null);
      setBusy(false);
      await load();
    }
  }

  return (
    <main className="mx-auto max-w-4xl px-4 py-10">
      <h1 className="font-display text-4xl font-semibold text-ink">My bookings</h1>
      <p className="mt-1 text-ink-soft">Everything you have booked, in one place.</p>

      <div className="mt-8 space-y-4">
        {error && <ErrorMessage>{error}</ErrorMessage>}
        {!bookings && !error && <Spinner label="Loading your bookings" />}
        {bookings?.length === 0 && (
          <div className="rounded-3xl bg-white p-10 text-center shadow-ticket">
            <p className="font-display text-2xl text-ink">No bookings yet</p>
            <p className="mt-1 text-ink-soft">When you book an event it will show up here.</p>
          </div>
        )}
        {bookings?.map((b) => (
          <article key={b.id} className={`rounded-3xl bg-white p-6 shadow-ticket ${b.status === 'cancelled' ? 'opacity-70' : ''}`}>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${categoryTone(b.event.category)}`}>{b.event.category}</span>
                <h2 className="mt-2 font-display text-2xl font-semibold text-ink">{b.event.name}</h2>
                <p className="text-sm text-ink-soft">
                  {b.event.venue} · {formatDateTime(b.event.startsAt)}
                </p>
              </div>
              <span
                className={`rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wide ${b.status === 'confirmed' ? 'bg-emerald-100 text-emerald-900' : 'bg-stone-200 text-stone-700'}`}
              >
                {b.status === 'confirmed' ? 'Confirmed' : 'Cancelled'}
              </span>
            </div>
            <dl className="mt-4 grid grid-cols-3 gap-4 border-t border-dashed border-ink/15 pt-4 text-sm">
              <div>
                <dt className="text-ink-faint">Tickets</dt>
                <dd className="font-semibold text-ink">{b.tickets}</dd>
              </div>
              <div>
                <dt className="text-ink-faint">Total</dt>
                <dd className="font-semibold text-ink">{formatPrice(b.totalPrice)}</dd>
              </div>
              <div>
                <dt className="text-ink-faint">Booked</dt>
                <dd className="font-semibold text-ink">{formatDateTime(b.bookedAt)}</dd>
              </div>
            </dl>
            {b.canCancel && (
              <div className="mt-4 flex justify-end">
                <Button variant="danger" onClick={() => setPending(b)} aria-label={`Cancel booking for ${b.event.name}`}>
                  Cancel
                </Button>
              </div>
            )}
          </article>
        ))}
      </div>

      {pending && (
        <Modal title="Cancel this booking?" onClose={() => setPending(null)}>
          <p className="text-ink-soft">
            {pending.tickets} ticket{pending.tickets === 1 ? '' : 's'} for <strong>{pending.event.name}</strong> will be released. This cannot be undone.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setPending(null)}>
              Keep booking
            </Button>
            <Button variant="danger" onClick={confirmCancel} disabled={busy}>
              Yes, cancel booking
            </Button>
          </div>
        </Modal>
      )}
    </main>
  );
}
