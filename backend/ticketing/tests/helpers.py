"""Shared test fixtures: a fake clock, a JSON-speaking client and factories for users/events.

Tokens for admins are minted with PyJWT directly (not through the code under test) so the tests stay
independent of the implementation they check.
"""
import itertools
import json
import time
from datetime import datetime, timedelta, timezone

import jwt
from django.conf import settings
from django.contrib.auth.hashers import make_password
from django.test import Client, TestCase, TransactionTestCase, override_settings

from ticketing import clock
from ticketing.models import User

NOW = datetime(2030, 1, 1, 12, 0, tzinfo=timezone.utc)
PASSWORD = 'Passw0rd!'
_codes = itertools.count(1)


def iso(dt: datetime) -> str:
    """ISO-8601 UTC with millisecond precision, e.g. 2030-01-08T12:00:00.000Z (what the API emits)."""
    dt = dt.astimezone(timezone.utc)
    return dt.strftime('%Y-%m-%dT%H:%M:%S.') + f'{dt.microsecond // 1000:03d}Z'


def sign_token(user_id: int, role: str, **claims) -> str:
    payload = {'sub': str(user_id), 'role': role, 'exp': int(time.time()) + 3600, **claims}
    return jwt.encode(payload, settings.JWT_SECRET, algorithm='HS256')


class ApiMixin:
    def setUp(self):
        super().setUp()
        self.now = NOW
        clock.set_provider(lambda: self.now)
        self.addCleanup(clock.reset)
        self.client = Client()

    def call(self, method: str, path: str, body=None, token: str | None = None, **extra):
        """Send a request and attach the decoded JSON body as `response.data`."""
        if token:
            extra['HTTP_AUTHORIZATION'] = f'Bearer {token}'
        payload = body if isinstance(body, (str, bytes)) else ('' if body is None else json.dumps(body))
        response = self.client.generic(method.upper(), path, data=payload, content_type='application/json', **extra)
        try:
            response.data = json.loads(response.content) if response.content else None
        except ValueError:  # e.g. an HTML error page: the API must always answer in JSON
            response.data = None
        return response

    def register(self, email: str = 'user@example.com', name: str = 'Test User', password: str = PASSWORD) -> dict:
        response = self.call('POST', '/api/auth/register', {'name': name, 'email': email, 'password': password})
        assert response.status_code == 201, response.content
        return response.data

    def user_token(self, email: str = 'user@example.com') -> str:
        return self.register(email)['token']

    def admin_token(self, email: str = 'admin@example.com') -> str:
        user = User.objects.create(name='Admin', email=email, password_hash=make_password(PASSWORD), role='admin')
        return sign_token(user.id, 'admin')

    def valid_event(self, **overrides) -> dict:
        event = {
            'code': f'EVT-{next(_codes):04d}',
            'name': 'Midnight Jazz',
            'venue': 'Blue Note Hall',
            'category': 'concert',
            'startsAt': iso(self.now + timedelta(days=7)),
            'price': 45.5,
            'seatsAvailable': 100,
        }
        event.update(overrides)
        return event

    def create_event(self, admin: str, **overrides) -> dict:
        response = self.call('POST', '/api/events', self.valid_event(**overrides), admin)
        assert response.status_code == 201, response.content
        return response.data


FAST_SETTINGS = dict(
    PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'],  # speed only; production uses PBKDF2
    AUTH_RATE_LIMIT=None,
)


@override_settings(**FAST_SETTINGS)
class ApiTestCase(ApiMixin, TestCase):
    pass


@override_settings(**FAST_SETTINGS)
class ApiTransactionTestCase(ApiMixin, TransactionTestCase):
    """For tests that need real commits (multi-threaded concurrency)."""
