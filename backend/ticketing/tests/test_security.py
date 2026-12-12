import base64
import json
import os
import subprocess
import sys
import time
from unittest import mock

import jwt
from django.conf import settings
from django.contrib.auth.hashers import identify_hasher
from django.test import override_settings

from ticketing import middleware
from ticketing.models import User
from ticketing.services import auth_service
from ticketing.services.auth_service import _dummy_hash

from .helpers import ApiTestCase, sign_token

BACKEND_DIR = settings.BASE_DIR


def b64(data: dict) -> str:
    return base64.urlsafe_b64encode(json.dumps(data).encode()).rstrip(b'=').decode()


class TokenForgeryTests(ApiTestCase):
    """Every way of presenting a bad credential to a protected route must end in 401."""

    def get_events(self, header=None):
        extra = {'HTTP_AUTHORIZATION': header} if header is not None else {}
        return self.call('GET', '/api/events', **extra)

    def assert_rejected(self, response):
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.data['error']['code'], 'UNAUTHENTICATED')

    def test_malformed_authorization_headers(self):
        for header in (None, '', 'Bearer', 'Bearer ', 'Basic abc123', 'bearer lowercase-scheme', 'Token abc', 'Bearer not.a.jwt'):
            with self.subTest(header):
                self.assert_rejected(self.get_events(header))

    def test_token_signed_with_another_secret(self):
        for secret in ('x' * 40, 'local-development-only-secret-0123456789abcdef-but-not-quite'):
            forged = jwt.encode({'sub': '1', 'role': 'admin', 'exp': int(time.time()) + 3600}, secret, algorithm='HS256')
            with self.subTest(secret[:10]):
                self.assert_rejected(self.get_events(f'Bearer {forged}'))

    def test_alg_none_token(self):
        token = f"{b64({'alg': 'none', 'typ': 'JWT'})}.{b64({'sub': '1', 'role': 'admin', 'exp': int(time.time()) + 3600})}."
        self.assert_rejected(self.get_events(f'Bearer {token}'))

    def test_token_using_a_different_hmac_algorithm(self):
        token = jwt.encode({'sub': '1', 'role': 'admin', 'exp': int(time.time()) + 3600}, settings.JWT_SECRET, algorithm='HS384')
        self.assert_rejected(self.get_events(f'Bearer {token}'))

    def test_expired_token(self):
        self.assert_rejected(self.get_events('Bearer ' + sign_token(1, 'user', exp=int(time.time()) - 10)))

    def test_token_without_expiry_or_subject(self):
        no_exp = jwt.encode({'sub': '1', 'role': 'user'}, settings.JWT_SECRET, algorithm='HS256')
        no_sub = jwt.encode({'role': 'user', 'exp': int(time.time()) + 60}, settings.JWT_SECRET, algorithm='HS256')
        for token in (no_exp, no_sub):
            self.assert_rejected(self.get_events(f'Bearer {token}'))

    def test_token_with_an_unknown_role_or_non_numeric_subject(self):
        for claims in ({'role': 'superadmin'}, {'role': 'user', 'sub': 'abc'}, {'role': None}):
            token = jwt.encode({'sub': '1', 'exp': int(time.time()) + 3600, **claims}, settings.JWT_SECRET, algorithm='HS256')
            with self.subTest(claims):
                self.assert_rejected(self.get_events(f'Bearer {token}'))

    def test_tampered_payload_keeps_the_old_signature(self):
        header, _, signature = self.user_token().split('.')
        forged_payload = b64({'sub': '1', 'role': 'admin', 'exp': int(time.time()) + 3600})
        self.assert_rejected(self.get_events(f'Bearer {header}.{forged_payload}.{signature}'))

    def test_a_user_token_cannot_reach_admin_routes(self):
        response = self.call('POST', '/api/events', self.valid_event(), self.user_token())
        self.assertEqual(response.status_code, 403)

    def test_unauthenticated_callers_cannot_probe_for_routes_or_methods(self):
        for method, path in (('GET', '/api/does-not-exist'), ('DELETE', '/api/events'), ('GET', '/api/events/1/book')):
            with self.subTest(f'{method} {path}'):
                self.assertEqual(self.call(method, path).status_code, 401)


class StartupConfigurationTests(ApiTestCase):
    def run_python(self, code: str, **env) -> subprocess.CompletedProcess:
        base = {k: v for k, v in os.environ.items() if k != 'JWT_SECRET'}
        return subprocess.run([sys.executable, '-c', code], cwd=BACKEND_DIR, env={**base, **env}, capture_output=True, text=True, timeout=60)

    def test_refuses_to_start_without_a_strong_jwt_secret(self):
        for env in ({}, {'JWT_SECRET': ''}, {'JWT_SECRET': 'too-short'}):
            with self.subTest(env):
                result = self.run_python('import config.settings', **env)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn('JWT_SECRET', result.stderr)

    def test_the_production_entry_point_never_falls_back_to_the_dev_secret(self):
        result = self.run_python('import os; os.environ["DJANGO_SETTINGS_MODULE"]="config.settings"; import config.wsgi')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('JWT_SECRET', result.stderr)

    def test_accepts_a_strong_secret(self):
        self.assertEqual(self.run_python('import config.settings', JWT_SECRET='s' * 32).returncode, 0)

    def test_the_production_hasher_is_pbkdf2_sha256_at_the_owasp_minimum_cost(self):
        import config.settings as project_settings

        self.assertEqual(project_settings.PASSWORD_HASHERS, ['ticketing.hashers.ProjectPBKDF2Hasher'])
        from ticketing.hashers import ProjectPBKDF2Hasher

        self.assertEqual(ProjectPBKDF2Hasher.algorithm, 'pbkdf2_sha256')
        self.assertGreaterEqual(ProjectPBKDF2Hasher.iterations, 600_000)

    def test_stored_passwords_use_the_production_hasher(self):
        import config.settings as project_settings

        with override_settings(PASSWORD_HASHERS=project_settings.PASSWORD_HASHERS):
            self.register('real@example.com')
        stored = User.objects.get(email='real@example.com').password_hash
        self.assertTrue(stored.startswith('pbkdf2_sha256$600000$'), stored[:25])

    def test_dummy_hash_has_the_same_cost_as_real_hashes(self):
        import config.settings as project_settings

        with override_settings(PASSWORD_HASHERS=project_settings.PASSWORD_HASHERS):
            self.register('real@example.com')
            real = identify_hasher(User.objects.get(email='real@example.com').password_hash)
            dummy = identify_hasher(_dummy_hash())
            self.assertEqual(dummy.algorithm, real.algorithm)
            self.assertEqual(_dummy_hash().split('$')[1], User.objects.get(email='real@example.com').password_hash.split('$')[1])

    def test_login_hashes_a_password_even_when_the_email_is_unknown(self):
        with mock.patch('ticketing.services.auth_service.check_password', wraps=lambda *a, **k: False) as check:
            self.call('POST', '/api/auth/login', {'email': 'ghost@example.com', 'password': 'whatever123'})
        self.assertEqual(check.call_count, 1)
        self.assertEqual(check.call_args.args[1], _dummy_hash())


class RateLimitTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        middleware.reset_rate_limits()
        self.addCleanup(middleware.reset_rate_limits)

    def login(self, **extra):
        return self.call('POST', '/api/auth/login', {'email': 'a@example.com', 'password': 'whatever123'}, **extra)

    def exhaust(self, limit, **extra):
        return [self.login(**extra).status_code for _ in range(limit)]

    @override_settings(AUTH_RATE_LIMIT={'max': 3, 'window_seconds': 60})
    def test_auth_routes_are_throttled_per_client(self):
        self.assertEqual(self.exhaust(3), [401, 401, 401])
        blocked = self.login()
        self.assertEqual(blocked.status_code, 429)
        self.assertEqual(blocked.data['error']['code'], 'RATE_LIMITED')
        self.assertGreaterEqual(int(blocked['Retry-After']), 1)
        self.assertEqual(self.call('POST', '/api/auth/register', {}).status_code, 429)  # shared budget across /api/auth/*
        self.assertEqual(self.login(REMOTE_ADDR='10.9.9.9').status_code, 401)  # a different client is unaffected

    @override_settings(AUTH_RATE_LIMIT={'max': 3, 'window_seconds': 60})
    def test_other_routes_are_not_throttled(self):
        token = self.user_token()
        self.exhaust(3)
        self.assertEqual(self.call('GET', '/api/events', token=token).status_code, 200)

    @override_settings(AUTH_RATE_LIMIT={'max': 2, 'window_seconds': 60})
    def test_the_budget_refills_after_the_window(self):
        clock = [1000.0]
        with mock.patch('ticketing.middleware.monotonic', lambda: clock[0]):
            self.exhaust(2)
            self.assertEqual(self.login().status_code, 429)
            clock[0] += 61
            self.assertEqual(self.login().status_code, 401)

    @override_settings(AUTH_RATE_LIMIT={'max': 2, 'window_seconds': 60}, TRUST_PROXY=0)
    def test_a_spoofed_forwarded_header_cannot_dodge_the_limit_without_a_proxy(self):
        for i in range(2):
            self.login(HTTP_X_FORWARDED_FOR=f'1.2.3.{i}')
        self.assertEqual(self.login(HTTP_X_FORWARDED_FOR='9.9.9.9').status_code, 429)

    @override_settings(AUTH_RATE_LIMIT={'max': 2, 'window_seconds': 60}, TRUST_PROXY=1)
    def test_behind_a_trusted_proxy_clients_are_told_apart_by_forwarded_address(self):
        # One proxy: the last address is the one the proxy saw; anything earlier is client-supplied and ignored.
        self.assertEqual(self.exhaust(2, HTTP_X_FORWARDED_FOR='spoofed-1, 7.7.7.7'), [401, 401])
        self.assertEqual(self.login(HTTP_X_FORWARDED_FOR='spoofed-2, 7.7.7.7').status_code, 429)
        self.assertEqual(self.login(HTTP_X_FORWARDED_FOR='spoofed-2, 8.8.8.8').status_code, 401)


class CorsAndHeadersTests(ApiTestCase):
    ALLOWED = 'http://localhost:5173'

    def test_allowed_origin_is_echoed(self):
        response = self.call('GET', '/api/health', HTTP_ORIGIN=self.ALLOWED)
        self.assertEqual(response['Access-Control-Allow-Origin'], self.ALLOWED)
        self.assertIn('Origin', response['Vary'])

    def test_other_origins_get_no_cors_headers(self):
        response = self.call('GET', '/api/health', HTTP_ORIGIN='https://evil.example')
        self.assertNotIn('Access-Control-Allow-Origin', response)

    def test_preflight_is_answered_for_allowed_origins_only(self):
        headers = {'HTTP_ACCESS_CONTROL_REQUEST_METHOD': 'POST', 'HTTP_ACCESS_CONTROL_REQUEST_HEADERS': 'authorization,content-type'}
        ok = self.call('OPTIONS', '/api/events', HTTP_ORIGIN=self.ALLOWED, **headers)
        self.assertEqual(ok.status_code, 204)
        self.assertEqual(ok['Access-Control-Allow-Origin'], self.ALLOWED)
        self.assertIn('POST', ok['Access-Control-Allow-Methods'])
        self.assertIn('authorization', ok['Access-Control-Allow-Headers'].lower())
        bad = self.call('OPTIONS', '/api/events', HTTP_ORIGIN='https://evil.example', **headers)
        self.assertNotIn('Access-Control-Allow-Origin', bad)

    @override_settings(CORS_ALLOWED_ORIGINS=[])
    def test_cors_is_closed_when_no_origin_is_configured(self):
        response = self.call('GET', '/api/health', HTTP_ORIGIN=self.ALLOWED)
        self.assertNotIn('Access-Control-Allow-Origin', response)

    def test_hardening_headers_are_present(self):
        response = self.call('GET', '/api/health')
        self.assertEqual(response['X-Content-Type-Options'], 'nosniff')
        self.assertEqual(response['X-Frame-Options'], 'DENY')


class InputAbuseTests(ApiTestCase):
    def test_oversized_bodies_are_refused_with_413(self):
        response = self.call('POST', '/api/auth/register', {'name': 'x' * 60_000, 'email': 'a@example.com', 'password': PASSWORD_OK})
        self.assertEqual(response.status_code, 413)
        self.assertEqual(response.data['error']['code'], 'PAYLOAD_TOO_LARGE')

    def test_deeply_nested_json_is_a_client_error_not_a_crash(self):
        response = self.call('POST', '/api/auth/login', '[' * 20_000 + ']' * 20_000)
        self.assertEqual(response.status_code, 400)

    def test_non_utf8_bodies_are_a_client_error(self):
        self.assertEqual(self.call('POST', '/api/auth/login', b'\xff\xfe{').status_code, 400)

    def test_sql_metacharacters_are_data_not_code(self):
        token = self.user_token()
        for payload in ("'; DROP TABLE events;--", "' OR '1'='1", '" OR ""="', '%', '\\'):
            with self.subTest(payload):
                response = self.call('GET', '/api/events/search?q=' + payload.replace('%', '%25').replace('#', '%23'), token=token)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.data, [])
        self.assertEqual(User.objects.count(), 1)

    def test_unexpected_errors_never_leak_internals(self):
        token = self.user_token()
        boom = RuntimeError('secret: C:/internal/path/db.sqlite3')
        with mock.patch('ticketing.views.event_service.list_upcoming', side_effect=boom), self.assertLogs('ticketing.http', 'ERROR'):
            response = self.call('GET', '/api/events', token=token)
        self.assertEqual(response.status_code, 500)
        self.assertEqual(response.data['error']['code'], 'INTERNAL_ERROR')
        self.assertNotIn('secret', response.content.decode())
        self.assertNotIn('Traceback', response.content.decode())


PASSWORD_OK = 'Passw0rd!'
