"""Business-rule layer. Services are framework-light: they raise AppError, never touch HTTP."""
from .auth_service import AuthService
from .booking_service import BookingService
from .event_service import EventService

auth_service = AuthService()
event_service = EventService()
booking_service = BookingService()
