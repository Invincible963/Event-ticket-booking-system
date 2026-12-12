"""Model -> JSON shapes. This is the public API contract (docs/ARCHITECTURE.md §5)."""
from datetime import datetime, timezone

from .models import Booking, Event, User
from .money import from_cents


def iso(dt: datetime) -> str:
    """ISO-8601 UTC with millisecond precision, e.g. 2030-01-08T12:00:00.000Z."""
    dt = dt.astimezone(timezone.utc)
    return dt.strftime('%Y-%m-%dT%H:%M:%S.') + f'{dt.microsecond // 1000:03d}Z'


def user_json(user: User) -> dict:
    return {'id': user.id, 'name': user.name, 'email': user.email, 'role': user.role}


def event_json(event: Event) -> dict:
    return {
        'id': event.id,
        'code': event.code,
        'name': event.name,
        'venue': event.venue,
        'category': event.category,
        'startsAt': iso(event.starts_at),
        'price': from_cents(event.price_cents),
        'seatsAvailable': event.seats_available,
    }


def booking_json(booking: Booking) -> dict:
    return {
        'id': booking.id,
        'userId': booking.user_id,
        'eventId': booking.event_id,
        'tickets': booking.tickets,
        'totalPrice': from_cents(booking.total_price_cents),
        'status': booking.status,
        'bookedAt': iso(booking.booked_at),
        'cancelledAt': iso(booking.cancelled_at) if booking.cancelled_at else None,
    }


def booking_with_event_json(booking: Booking, can_cancel: bool) -> dict:
    """A booking joined with the event details the UI needs to render it."""
    e = booking.event
    event = {'id': e.id, 'code': e.code, 'name': e.name, 'venue': e.venue, 'category': e.category,
             'startsAt': iso(e.starts_at), 'price': from_cents(e.price_cents)}
    return {**booking_json(booking), 'event': event, 'canCancel': can_cancel}
