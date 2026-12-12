"""Request validation. Hand-written and allow-list based: only known fields are read, everything else in
the body is ignored (so `role`, `isAdmin`, ... can never be mass-assigned)."""
import math
import re
from datetime import datetime, timezone

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import validate_email

from .errors import AppError
from .money import to_cents


class Issues:
    """Collects field problems, then raises one VALIDATION_FAILED error describing all of them."""

    def __init__(self):
        self.items: list[dict] = []

    def add(self, field: str, issue: str) -> None:
        self.items.append({'field': field, 'issue': issue})

    def raise_if_any(self) -> None:
        if self.items:
            first = self.items[0]
            prefix = f"{first['field']}: " if first['field'] else ''
            raise AppError('VALIDATION_FAILED', f"{prefix}{first['issue']}", self.items)


def require_object(body) -> dict:
    if not isinstance(body, dict):
        raise AppError('VALIDATION_FAILED', 'Request body must be a JSON object.', [{'field': '', 'issue': 'must be a JSON object'}])
    return body


def text(body: dict, key: str, issues: Issues, max_len: int, strip: bool = True):
    """A required non-empty string, trimmed unless `strip` is False. Returns None (after recording why) if invalid."""
    value = body.get(key)
    if value is None:
        issues.add(key, 'is required')
        return None
    if not isinstance(value, str):
        issues.add(key, 'must be a string')
        return None
    cleaned = value.strip() if strip else value
    if not cleaned.strip():
        issues.add(key, 'is required')
        return None
    if len(cleaned) > max_len:
        issues.add(key, f'must be at most {max_len} characters')
        return None
    return cleaned


ISO_INSTANT = re.compile(r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$')
QUERY_NUMBER = re.compile(r'^\d+(\.\d+)?$')
TIMEZONE_MESSAGE = 'must be an ISO-8601 date-time with a timezone'


def instant(value, field: str, issues: Issues):
    """An ISO-8601 date-time that carries a timezone -> aware datetime, else records an issue."""
    if isinstance(value, str) and ISO_INSTANT.match(value):
        try:
            parsed = datetime.fromisoformat(value)
            parsed.astimezone(timezone.utc)  # surfaces out-of-range values early
            return parsed
        except (ValueError, OverflowError):
            pass
    issues.add(field, TIMEZONE_MESSAGE)
    return None


def number(body: dict, key: str, issues: Issues, *, lo: int, hi: int, whole: bool = False, cents: bool = False):
    """A required JSON number within [lo, hi]. JSON booleans are not numbers (Python's bool is an int subclass)."""
    value = body.get(key)
    if value is None:
        issues.add(key, 'is required')
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)) or (isinstance(value, float) and not math.isfinite(value)):
        issues.add(key, 'must be a number')
        return None
    if whole and value != math.floor(value):
        issues.add(key, 'must be a whole number')
    elif value < lo:
        issues.add(key, 'must be 0 or more' if lo == 0 else f'must be at least {lo}')
    elif value > hi:
        issues.add(key, f'must be at most {hi}')
    elif cents and abs(value * 100 - round(value * 100)) > 1e-6:
        issues.add(key, 'must have at most 2 decimal places')
    else:
        return int(value) if whole else value
    return None


def parse_event(body) -> dict:
    body = require_object(body)
    issues = Issues()
    code = text(body, 'code', issues, 40)
    name = text(body, 'name', issues, 150)
    venue = text(body, 'venue', issues, 150)
    category = text(body, 'category', issues, 50)
    starts_at = instant(body.get('startsAt'), 'startsAt', issues) if body.get('startsAt') is not None else issues.add('startsAt', 'is required')
    price = number(body, 'price', issues, lo=0, hi=1_000_000, cents=True)
    seats = number(body, 'seatsAvailable', issues, lo=0, hi=1_000_000, whole=True)
    issues.raise_if_any()
    return {'code': code, 'name': name, 'venue': venue, 'category': category, 'starts_at': starts_at,
            'price_cents': to_cents(price), 'seats_available': seats}


def parse_add_seats(body) -> int:
    body = require_object(body)
    issues = Issues()
    seats = number(body, 'seats', issues, lo=1, hi=1_000_000, whole=True)
    issues.raise_if_any()
    return seats


def parse_search(params) -> dict:
    """`params` is a QueryDict. Every filter is optional; each may appear at most once."""
    issues = Issues()
    raw: dict[str, str] = {}
    for key in ('q', 'name', 'venue', 'category', 'from', 'to', 'minPrice', 'maxPrice'):
        values = params.getlist(key)
        if len(values) > 1:
            issues.add(key, 'must be provided only once')
        elif values:
            raw[key] = values[0].strip()

    filters: dict = {}
    for key, limit in (('q', 150), ('name', 150), ('venue', 150), ('category', 50)):
        if key in raw:
            if len(raw[key]) > limit:
                issues.add(key, f'must be at most {limit} characters')
            filters[key] = raw[key]
    for key in ('from', 'to'):
        if key in raw:
            filters[key] = instant(raw[key], key, issues)
    for key in ('minPrice', 'maxPrice'):
        if key in raw:
            if QUERY_NUMBER.match(raw[key]):
                filters[f'{key}Cents'] = to_cents(float(raw[key]))
            else:
                issues.add(key, 'must be a non-negative number')

    lo, hi = filters.get('minPriceCents'), filters.get('maxPriceCents')
    if lo is not None and hi is not None and lo > hi:
        issues.add('minPrice', 'minPrice must not exceed maxPrice')
    start, end = filters.get('from'), filters.get('to')
    if start and end and start > end:
        issues.add('from', 'from must not be after to')
    issues.raise_if_any()
    return filters


def parse_register(body) -> dict:
    body = require_object(body)
    issues = Issues()
    name = text(body, 'name', issues, 100)

    email = text(body, 'email', issues, 254)
    if email is not None:
        try:
            validate_email(email)
        except ValidationError:
            issues.add('email', 'must be a valid email')

    password = text(body, 'password', issues, settings.PASSWORD_MAX_LENGTH, strip=False)
    if password is not None and len(password) < 8:
        issues.add('password', 'must be at least 8 characters')

    issues.raise_if_any()
    return {'name': name, 'email': email, 'password': password}


def parse_login(body) -> dict:
    body = require_object(body)
    issues = Issues()
    email = text(body, 'email', issues, 254)
    password = text(body, 'password', issues, 1024, strip=False)
    issues.raise_if_any()
    return {'email': email, 'password': password}
