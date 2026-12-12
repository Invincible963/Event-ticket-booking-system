import type { EventItem } from '../api/types';
import { categoryTone, formatDateTime, formatPrice } from '../lib/format';
import { getBookability } from '../lib/eventStatus';
import { Button } from './ui';

interface EventCardProps {
  event: EventItem;
  now: Date;
  onBook: (event: EventItem) => void;
}

/** A ticket-shaped card: details on the left, a perforated stub with price and Book on the right. */
export function EventCard({ event, now, onBook }: EventCardProps) {
  const status = getBookability(event, now);
  const lowStock = status.canBook && event.seatsAvailable <= 5;

  const availability = !status.canBook
    ? status.reason === 'started'
      ? 'Already started'
      : 'Sold out'
    : lowStock
      ? `Only ${event.seatsAvailable} seat${event.seatsAvailable === 1 ? '' : 's'} left`
      : `${event.seatsAvailable} seats left`;

  return (
    <article className="relative flex flex-col overflow-hidden rounded-3xl bg-white shadow-ticket md:flex-row">
      <div className="flex-1 p-6">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${categoryTone(event.category)}`}>{event.category}</span>
          <span className="text-xs font-medium uppercase tracking-wider text-ink-faint">{event.code}</span>
        </div>
        <h3 className="mt-3 font-display text-2xl font-semibold leading-tight text-ink">{event.name}</h3>
        <dl className="mt-3 space-y-1 text-sm text-ink-soft">
          <div className="flex gap-2">
            <dt className="sr-only">Venue</dt>
            <dd>{event.venue}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="sr-only">Date</dt>
            <dd>
              <time dateTime={event.startsAt}>{formatDateTime(event.startsAt)}</time>
            </dd>
          </div>
        </dl>
      </div>

      {/* Perforation: dashed rule plus two "bites" that match the page background. */}
      <div className="relative md:w-px" aria-hidden>
        <div className="mx-6 border-t-2 border-dashed border-ink/15 md:mx-0 md:h-full md:border-l-2 md:border-t-0" />
        <span className="absolute -left-3 top-0 h-6 w-6 -translate-y-1/2 rounded-full bg-paper md:left-1/2 md:-translate-x-1/2" />
        <span className="absolute -right-3 top-0 h-6 w-6 -translate-y-1/2 rounded-full bg-paper md:bottom-0 md:left-1/2 md:right-auto md:top-auto md:-translate-x-1/2 md:translate-y-1/2" />
      </div>

      <div className="flex items-center justify-between gap-4 bg-paper-dark/60 p-6 md:w-56 md:flex-col md:items-stretch md:justify-center">
        <div>
          <p className="font-display text-3xl font-semibold text-ink">{formatPrice(event.price)}</p>
          <p className={`text-sm ${lowStock ? 'font-semibold text-accent-dark' : 'text-ink-soft'}`}>{availability}</p>
        </div>
        <Button
          onClick={() => onBook(event)}
          disabled={!status.canBook}
          aria-label={`Book ${event.name}`}
          title={!status.canBook ? (status.reason === 'started' ? 'This event has already started' : 'This event is sold out') : undefined}
        >
          Book
        </Button>
      </div>
    </article>
  );
}
