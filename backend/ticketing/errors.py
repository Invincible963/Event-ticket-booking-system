"""Domain errors. Services raise these; the HTTP layer maps them to responses, so business code never
touches HTTP concepts."""

STATUS_BY_CODE = {
    'VALIDATION_FAILED': 400,
    'INVALID_TICKET_COUNT': 400,
    'UNAUTHENTICATED': 401,
    'INVALID_CREDENTIALS': 401,
    'FORBIDDEN': 403,
    'NOT_FOUND': 404,
    'EMAIL_TAKEN': 409,
    'DUPLICATE_EVENT_CODE': 409,
    'INSUFFICIENT_SEATS': 409,
    'EVENT_STARTED': 409,
    'ALREADY_CANCELLED': 409,
    'EVENT_HAS_BOOKINGS': 409,
    'PAYLOAD_TOO_LARGE': 413,
    'RATE_LIMITED': 429,
    'INTERNAL_ERROR': 500,
}


class AppError(Exception):
    def __init__(self, code: str, message: str, details: list | None = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.details = details
        self.status = STATUS_BY_CODE[code]
