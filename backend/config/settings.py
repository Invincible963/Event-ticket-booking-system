"""Environment-driven settings, validated once at start-up."""
import hmac
import os
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent

# No built-in fallback secret: a default that ships in the source would let anyone mint admin tokens
# for any deployment that forgot to set one. Local dev supplies its own via .env.development.
JWT_SECRET = os.environ.get('JWT_SECRET', '')
if len(JWT_SECRET) < 32:
    raise ImproperlyConfigured(
        'JWT_SECRET must be set to a random string of at least 32 characters (see backend/.env.example).'
    )
JWT_TTL_SECONDS = 3600

# Django's own signing key is unused (no sessions/cookies), but must exist; derive it so it differs from the JWT key.
SECRET_KEY = hmac.new(JWT_SECRET.encode(), b'django-secret-key', 'sha256').hexdigest()

DEBUG = os.environ.get('DEBUG') == '1'
ALLOWED_HOSTS = ['localhost', '127.0.0.1', '[::1]', *filter(None, os.environ.get('ALLOWED_HOSTS', '').split(','))]

INSTALLED_APPS = ['ticketing']

MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
    'ticketing.middleware.CorsMiddleware',
    'ticketing.middleware.AuthRateLimitMiddleware',
]

ROOT_URLCONF = 'config.urls'
WSGI_APPLICATION = 'config.wsgi.application'
APPEND_SLASH = False
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

_db_path = Path(os.environ.get('DB_PATH', BASE_DIR / 'data' / 'tickets.db'))
_db_path.parent.mkdir(parents=True, exist_ok=True)
DATABASES = {
    'default': {
        'ENGINE': 'django.db.backends.sqlite3',
        'NAME': _db_path,
        'OPTIONS': {
            # Every atomic() block starts with BEGIN IMMEDIATE: the write lock is taken up front, so the
            # check-and-decrement of seats can never interleave with another writer (see docs/ARCHITECTURE.md §6).
            'transaction_mode': 'IMMEDIATE',
            'timeout': 20,
            'init_command': 'PRAGMA journal_mode=WAL;',
        },
        # A file (not the default shared in-memory DB) so multi-threaded concurrency tests work.
        'TEST': {'NAME': BASE_DIR / 'data' / 'test.sqlite3'},
    }
}

USE_TZ = True
TIME_ZONE = 'UTC'

# Request bodies above 50 KB are refused with 413 (the API only ever receives tiny JSON documents).
DATA_UPLOAD_MAX_MEMORY_SIZE = 50 * 1024

# Browser origins allowed to call the API cross-origin. Empty list = CORS closed.
CORS_ALLOWED_ORIGINS = [o.strip() for o in os.environ.get('CORS_ORIGIN', 'http://localhost:5173').split(',') if o.strip()]

# Number of reverse proxies in front of the app (0 = none). Only then is X-Forwarded-For trusted for rate limiting.
TRUST_PROXY = int(os.environ.get('TRUST_PROXY') or 0)

# Throttle for /api/auth/*: at most `max` requests per client per `window_seconds`. None disables it.
AUTH_RATE_LIMIT = {'max': 50, 'window_seconds': 15 * 60}

# Password hashing: PBKDF2-SHA256 from hashlib (no native build step) at OWASP's minimum cost; see ticketing/hashers.py.
PASSWORD_HASHERS = ['ticketing.hashers.ProjectPBKDF2Hasher']
PASSWORD_MAX_LENGTH = 128
