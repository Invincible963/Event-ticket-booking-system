import os
from datetime import timedelta

from django.contrib.auth.hashers import make_password
from django.core.management.base import BaseCommand

from ticketing import clock
from ticketing.models import Event, User
from ticketing.money import to_cents

DEFAULT_EMAIL, DEFAULT_PASSWORD = 'admin@example.com', 'Admin123!'

# (code, name, venue, category, days from now, hour (UTC), price, seats)
SAMPLES = [
    ('JAZZ-001', 'Midnight Jazz Revival', 'Blue Note Hall', 'concert', 7, 19, 45, 120),
    ('TECH-001', 'Future of Web Summit', 'Grand Convention Centre', 'conference', 14, 9, 199.99, 300),
    ('SPRT-001', 'City Derby: Rovers vs United', 'Riverside Stadium', 'sports', 10, 15, 35, 500),
    ('THTR-001', 'Hamlet — A Modern Retelling', 'Old Vic Theatre', 'theatre', 21, 20, 60, 8),
    ('CONC-002', 'Indie Sunset Festival', 'Lakeside Park', 'concert', 30, 16, 79, 0),
    ('CONF-002', 'Data & AI Leaders Forum', 'Skyline Tower', 'conference', 45, 10, 249, 150),
]


class Command(BaseCommand):
    help = 'Create an admin account and sample events. Safe to re-run (skips what exists).'

    def handle(self, *args, **options):
        say = self.stdout.write if options['verbosity'] > 0 else (lambda *_: None)
        email = os.environ.get('ADMIN_EMAIL', DEFAULT_EMAIL).strip().lower()
        password = os.environ.get('ADMIN_PASSWORD', DEFAULT_PASSWORD)
        if not User.objects.filter(email=email).exists():
            User.objects.create(name='Admin', email=email, password_hash=make_password(password), role='admin')
            say(f'Created admin {email}')
            if password == DEFAULT_PASSWORD:
                say(self.style.WARNING('Using the demo admin password: set ADMIN_PASSWORD for anything but local use.'))

        now = clock.now()
        for code, name, venue, category, days, hour, price, seats in SAMPLES:
            starts_at = (now + timedelta(days=days)).replace(hour=hour, minute=0, second=0, microsecond=0)
            Event.objects.get_or_create(
                code=code,
                defaults=dict(name=name, venue=venue, category=category, starts_at=starts_at, price_cents=to_cents(price), seats_available=seats),
            )
        say('Seed complete.')
