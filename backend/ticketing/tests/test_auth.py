import time

import jwt
from django.conf import settings

from ticketing.models import User

from .helpers import PASSWORD, ApiTestCase


def valid_registration(**overrides):
    body = {'name': 'Asha Rao', 'email': 'asha@example.com', 'password': PASSWORD}
    body.update(overrides)
    return body


class HealthAndEnvelopeTests(ApiTestCase):
    def test_health_is_public(self):
        response = self.call('GET', '/api/health')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, {'status': 'ok'})

    def test_unknown_route_uses_the_error_envelope(self):
        response = self.call('GET', '/nope')
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.data['error']['code'], 'NOT_FOUND')
        self.assertIn('message', response.data['error'])


class RegisterTests(ApiTestCase):
    def post(self, body):
        return self.call('POST', '/api/auth/register', body)

    def test_creates_a_user_and_returns_a_token(self):
        response = self.post(valid_registration())
        self.assertEqual(response.status_code, 201)
        user = response.data['user']
        self.assertEqual((user['name'], user['email'], user['role']), ('Asha Rao', 'asha@example.com', 'user'))
        self.assertIsInstance(user['id'], int)
        self.assertTrue(response.data['token'])

    def test_never_returns_the_password_or_its_hash(self):
        response = self.post(valid_registration())
        self.assertEqual(set(response.data), {'user', 'token'})
        self.assertEqual(set(response.data['user']), {'id', 'name', 'email', 'role'})

    def test_stores_a_salted_hash_not_the_password(self):
        self.post(valid_registration())
        stored = User.objects.get(email='asha@example.com').password_hash
        self.assertNotIn(PASSWORD, stored)
        self.assertGreater(len(stored), 30)

    def test_cannot_self_assign_admin(self):
        response = self.post(valid_registration(role='admin', isAdmin=True))
        self.assertEqual(response.data['user']['role'], 'user')
        self.assertEqual(User.objects.get(email='asha@example.com').role, 'user')

    def test_normalises_email_to_lower_case(self):
        response = self.post(valid_registration(email='  Asha@Example.COM '))
        self.assertEqual(response.data['user']['email'], 'asha@example.com')

    def test_rejects_a_duplicate_email_case_insensitively(self):
        self.post(valid_registration())
        response = self.post(valid_registration(email='ASHA@example.com', name='Someone Else'))
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.data['error']['code'], 'EMAIL_TAKEN')

    def test_rejects_invalid_input(self):
        cases = {
            'missing name': valid_registration(name=''),
            'blank name': valid_registration(name='   '),
            'bad email': valid_registration(email='not-an-email'),
            'short password': valid_registration(password='short'),
            'password too long': valid_registration(password='x' * 129),
            'non-string password': valid_registration(password=12345678),
            'name too long': valid_registration(name='n' * 101),
        }
        for label, body in cases.items():
            with self.subTest(label):
                response = self.post(body)
                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.data['error']['code'], 'VALIDATION_FAILED')
        self.assertEqual(User.objects.count(), 0)

    def test_validation_errors_name_the_field(self):
        response = self.post(valid_registration(email='nope'))
        self.assertEqual(response.data['error']['details'], [{'field': 'email', 'issue': 'must be a valid email'}])
        self.assertTrue(response.data['error']['message'].startswith('email'))

    def test_rejects_a_body_that_is_not_a_json_object(self):
        for body in ('[]', '"text"', '123', 'null'):
            with self.subTest(body):
                self.assertEqual(self.post(body).status_code, 400)

    def test_rejects_malformed_json(self):
        response = self.post('{"name": ')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data['error']['code'], 'VALIDATION_FAILED')

    def test_rejects_json_constants_that_are_not_valid_json(self):
        self.assertEqual(self.post('{"name": NaN}').status_code, 400)

    def test_issues_a_one_hour_hs256_token_for_the_new_user(self):
        data = self.post(valid_registration()).data
        header = jwt.get_unverified_header(data['token'])
        claims = jwt.decode(data['token'], settings.JWT_SECRET, algorithms=['HS256'])
        self.assertEqual(header['alg'], 'HS256')
        self.assertEqual(claims['sub'], str(data['user']['id']))
        self.assertEqual(claims['role'], 'user')
        self.assertAlmostEqual(claims['exp'], time.time() + 3600, delta=30)


class LoginTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.register('asha@example.com', 'Asha Rao')

    def login(self, email='asha@example.com', password=PASSWORD):
        return self.call('POST', '/api/auth/login', {'email': email, 'password': password})

    def test_returns_user_and_token_for_valid_credentials(self):
        response = self.login()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['user']['email'], 'asha@example.com')
        self.assertTrue(response.data['token'])

    def test_email_is_case_insensitive(self):
        self.assertEqual(self.login(email=' ASHA@Example.com ').status_code, 200)

    def test_wrong_password_and_unknown_email_look_identical(self):
        wrong = self.login(password='Wrong-password1')
        unknown = self.login(email='ghost@example.com')
        self.assertEqual((wrong.status_code, unknown.status_code), (401, 401))
        self.assertEqual(wrong.data, unknown.data)
        self.assertEqual(wrong.data['error']['code'], 'INVALID_CREDENTIALS')

    def test_rejects_missing_fields(self):
        for body in ({}, {'email': 'asha@example.com'}, {'password': PASSWORD}, {'email': '', 'password': ''}):
            with self.subTest(body):
                response = self.call('POST', '/api/auth/login', body)
                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.data['error']['code'], 'VALIDATION_FAILED')

    def test_only_post_is_routed(self):
        self.assertEqual(self.call('GET', '/api/auth/login').status_code, 404)
