import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/client';
import type { EventItem, SearchParams } from '../api/types';
import { BookDialog } from '../components/BookDialog';
import { EventCard } from '../components/EventCard';
import { EventFilters, EMPTY_FILTERS, filtersToParams, type Filters } from '../components/EventFilters';
import { useToast } from '../components/Toast';
import { Button, ErrorMessage, Spinner } from '../components/ui';
import { useNow } from '../lib/useNow';

/** Returns `value`, but only after it has stopped changing for `delay` ms. */
function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return debounced;
}

/** Dashboard: all upcoming events with search, filters and the booking flow. */
export function EventsPage({ now: nowOverride }: { now?: Date }) {
  const liveNow = useNow();
  const now = nowOverride ?? liveNow;
  const { notify } = useToast();

  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const debounced = useDebounced(filters, 300);
  const params: SearchParams | null = useMemo(() => filtersToParams(debounced), [debounced]);
  const filterProblem = useMemo(() => {
    const { minPrice, maxPrice } = filters;
    return minPrice && maxPrice && Number(minPrice) > Number(maxPrice) ? 'Min price cannot be higher than max price.' : null;
  }, [filters]);

  const [events, setEvents] = useState<EventItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [booking, setBooking] = useState<EventItem | null>(null);
  const latestRequest = useRef(0);

  const load = useCallback(async () => {
    if (!params) return;
    const id = ++latestRequest.current;
    try {
      const result = await api.searchEvents(params);
      if (id === latestRequest.current) {
        setEvents(result);
        setError(null);
      }
    } catch (err) {
      if (id === latestRequest.current) setError(err instanceof Error ? err.message : 'Could not load events.');
    }
  }, [params]);

  useEffect(() => {
    void load();
  }, [load]);

  const hasFilters = JSON.stringify(filters) !== JSON.stringify(EMPTY_FILTERS);

  return (
    <main className="mx-auto max-w-6xl px-4 pb-16">
      <section className="relative mt-6 overflow-hidden rounded-[2rem] bg-night px-6 py-12 text-white sm:px-12">
        <div className="pointer-events-none absolute -right-16 -top-16 h-72 w-72 rounded-full bg-accent/30 blur-3xl" aria-hidden />
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-[#ff7a5c]">Upcoming events</p>
        <h1 className="mt-3 max-w-xl font-display text-4xl font-semibold leading-tight sm:text-5xl">Find your next unforgettable night.</h1>
        <p className="mt-3 max-w-lg text-white/70">Concerts, conferences, matches and theatre. Pick a date, grab your tickets, done.</p>
      </section>

      <EventFilters value={filters} onChange={setFilters} onClear={() => setFilters(EMPTY_FILTERS)} canClear={hasFilters} />
      {filterProblem && (
        <div className="mt-3">
          <ErrorMessage>{filterProblem}</ErrorMessage>
        </div>
      )}

      <section aria-live="polite" aria-label="Events" className="mt-8 space-y-5">
        {error && (
          <div className="flex flex-wrap items-center gap-3">
            <ErrorMessage>{error}</ErrorMessage>
            <Button variant="secondary" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        )}
        {!events && !error && <Spinner label="Loading events" />}
        {events?.length === 0 && (
          <div className="rounded-3xl bg-white p-10 text-center shadow-ticket">
            <p className="font-display text-2xl text-ink">No events found</p>
            <p className="mt-1 text-ink-soft">Try widening your search or clearing the filters.</p>
          </div>
        )}
        {events?.map((event) => <EventCard key={event.id} event={event} now={now} onBook={setBooking} />)}
      </section>

      {booking && (
        <BookDialog
          event={booking}
          onClose={() => setBooking(null)}
          onBooked={() => {
            setBooking(null);
            notify(`Booking confirmed for ${booking.name}!`);
            void load();
          }}
        />
      )}
    </main>
  );
}
