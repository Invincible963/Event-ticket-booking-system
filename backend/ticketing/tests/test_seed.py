import os
from unittest import mock

from django.core.management import call_command

from ticketing import clock
from ticketing.models import Event, User

from .helpers import PASSWORD, ApiTestCase


class SeedCommandTests(ApiTestCase):
    env = {'ADMIN_EMAIL': 'Boss@Example.com', 'ADMIN_PASSWORD': PASSWORD}

    def seed(self):
        with mock.patch.dict(os.environ, self.env):
            call_command('seed', verbosity=0)

    def test_creates_an_admin_who_can_log_in_and_sample_events(self):
        self.seed()
        admin = User.objects.get(email='boss@example.com')
        self.assertEqual(admin.role, 'admin')
        self.assertEqual(self.call('POST', '/api/auth/login', {'email': 'boss@example.com', 'password': PASSWORD}).data['user']['role'], 'admin')
        self.assertGreaterEqual(Event.objects.count(), 6)
        self.assertTrue(all(e.starts_at > clock.now() for e in Event.objects.all()))
        self.assertTrue(Event.objects.filter(seats_available=0).exists())  # one sold-out event to demo the disabled button

    def test_is_safe_to_run_twice(self):
        self.seed()
        counts = (User.objects.count(), Event.objects.count())
        self.seed()
        self.assertEqual((User.objects.count(), Event.objects.count()), counts)
