import math
from collections.abc import Callable
from datetime import datetime

from django.db import transaction

from .. import clock
from ..errors import AppError
from ..models import Booking, Event

# SQLite integers are 64-bit and seat counts are bounded far below this; anything larger cannot be satisfied.
_UNSATISFIABLE = 2**31


def _ticket_count(value) -> int:
    """A whole number >= 1. JSON booleans, strings, fractions and nulls are rejected."""
    valid = (
        not isinstance(value, bool)
        and isinstance(value, (int, float))
        and (isinstance(value, int) or (math.isfinite(value) and value == math.floor(value)))
        and value >= 1
    )
    if not valid:
        raise AppError('INVALID_TICKET_COUNT', 'Number of tickets must be a whole number of at least 1.')
    return int(value)


class BookingService:
    """Booking rules: ticket-count validation, no past events, price frozen at booking time, owner-only
    cancellation before the event starts. Each operation runs in one write transaction so seat counts and
    booking rows can never disagree."""

    def __init__(self, now: Callable[[], datetime] = clock.now):
        self.now = now

    def book(self, user_id: int, event_id: int, tickets) -> Booking:
        count = _ticket_count(tickets)
        now = self.now()
        with transaction.atomic():
            event = Event.objects.filter(id=event_id).first()
            if event is None:
                raise AppError('NOT_FOUND', 'Event not found.')
            if event.starts_at <= now:
                raise AppError('EVENT_STARTED', 'This event has already started and can no longer be booked.')
            if count >= _UNSATISFIABLE or not Event.objects.reserve_seats(event_id, count, now):
                left = event.seats_available
                message = 'This event is sold out.' if left == 0 else f"Only {left} seat{'' if left == 1 else 's'} left; you asked for {count}."
                raise AppError('INSUFFICIENT_SEATS', message)
            return Booking.objects.create(
                user_id=user_id, event=event, tickets=count, total_price_cents=event.price_cents * count, status='confirmed', booked_at=now
            )

    def list_for_user(self, user_id: int) -> list[tuple[Booking, bool]]:
        """The user's bookings (newest first) paired with whether each can still be cancelled."""
        now = self.now()
        bookings = Booking.objects.filter(user_id=user_id).select_related('event').order_by('-booked_at', '-id')
        return [(b, b.status == 'confirmed' and b.event.starts_at > now) for b in bookings]

    def cancel(self, user_id: int, booking_id: int) -> Booking:
        now = self.now()
        with transaction.atomic():
            booking = Booking.objects.select_related('event').filter(id=booking_id).first()
            if booking is None:
                raise AppError('NOT_FOUND', 'Booking not found.')
            if booking.user_id != user_id:
                raise AppError('FORBIDDEN', 'You can only cancel your own bookings.')
            if booking.status == 'cancelled':
                raise AppError('ALREADY_CANCELLED', 'This booking has already been cancelled.')
            if booking.event.starts_at <= now:
                raise AppError('EVENT_STARTED', 'This event has already started; the booking can no longer be cancelled.')
            changed = Booking.objects.filter(id=booking_id, status='confirmed').update(status='cancelled', cancelled_at=now)
            if changed != 1:  # guards a double cancel that slipped past the check above
                raise AppError('ALREADY_CANCELLED', 'This booking has already been cancelled.')
            Event.objects.add_seats(booking.event_id, booking.tickets)
            booking.refresh_from_db()
            return booking
