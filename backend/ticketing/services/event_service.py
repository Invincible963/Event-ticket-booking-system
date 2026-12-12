from collections.abc import Callable
from datetime import datetime

from django.db import IntegrityError, transaction

from .. import clock
from ..errors import AppError
from ..models import Booking, Event


class EventService:
    """Business rules for events: unique codes, upcoming-only listings, safe deletion."""

    def __init__(self, now: Callable[[], datetime] = clock.now):
        self.now = now

    def list_upcoming(self) -> list[Event]:
        return list(Event.objects.upcoming(self.now()).order_by('starts_at', 'id'))

    def search(self, filters: dict) -> list[Event]:
        return list(Event.objects.upcoming(self.now()).search(filters))

    def create(self, data: dict) -> Event:
        self._assert_code_free(data['code'])
        try:
            return Event.objects.create(**data)
        except IntegrityError:  # two admins adding the same code at once
            raise _duplicate_code() from None

    def update(self, event_id: int, data: dict) -> Event:
        with transaction.atomic():
            event = self.get_or_throw(event_id)
            self._assert_code_free(data['code'], except_id=event_id)
            for field, value in data.items():
                setattr(event, field, value)
            event.save()
            return event

    def delete(self, event_id: int) -> None:
        with transaction.atomic():
            event = self.get_or_throw(event_id)
            if Booking.objects.filter(event=event, status='confirmed').exists():
                raise AppError('EVENT_HAS_BOOKINGS', 'This event has confirmed bookings and cannot be deleted.')
            event.delete()  # cascades to its (cancelled) bookings

    def add_seats(self, event_id: int, seats: int) -> Event:
        """Admin capacity top-up. Returns the updated event."""
        with transaction.atomic():
            event = self.get_or_throw(event_id)
            Event.objects.add_seats(event_id, seats)
            event.refresh_from_db()
            return event

    def get_or_throw(self, event_id: int) -> Event:
        event = Event.objects.filter(id=event_id).first()
        if event is None:
            raise AppError('NOT_FOUND', 'Event not found.')
        return event

    @staticmethod
    def _assert_code_free(code: str, except_id: int | None = None) -> None:
        if Event.objects.filter(code__iexact=code).exclude(id=except_id).exists():
            raise AppError('DUPLICATE_EVENT_CODE', f'An event with code "{code}" already exists.')


def _duplicate_code() -> AppError:
    return AppError('DUPLICATE_EVENT_CODE', 'An event with this code already exists.')
