"""Cross-cutting HTTP concerns: CORS and throttling of the auth routes."""
import math
import threading
from collections import defaultdict
from time import monotonic

from django.conf import settings
from django.http import HttpResponse

from .errors import AppError
from .http import error_response

ALLOWED_METHODS = 'GET, HEAD, POST, PUT, PATCH, DELETE'


class CorsMiddleware:
    """Echoes the request's Origin only if it is on the allow-list (settings.CORS_ALLOWED_ORIGINS).
    With an empty list CORS is closed: browsers on other origins cannot read API responses."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        origin = request.META.get('HTTP_ORIGIN')
        allowed = origin is not None and origin in settings.CORS_ALLOWED_ORIGINS
        is_preflight = request.method == 'OPTIONS' and 'HTTP_ACCESS_CONTROL_REQUEST_METHOD' in request.META
        response = HttpResponse(status=204) if is_preflight else self.get_response(request)
        response['Vary'] = 'Origin' if not response.has_header('Vary') else f"{response['Vary']}, Origin"
        if allowed:
            response['Access-Control-Allow-Origin'] = origin
            if is_preflight:
                response['Access-Control-Allow-Methods'] = ALLOWED_METHODS
                response['Access-Control-Allow-Headers'] = request.META.get('HTTP_ACCESS_CONTROL_REQUEST_HEADERS', 'authorization, content-type')
                response['Access-Control-Max-Age'] = '600'
        return response


# --- throttling of /api/auth/* ------------------------------------------------------------------------

_lock = threading.Lock()
_hits: dict[str, list[float]] = defaultdict(list)  # client address -> timestamps inside the current window


def reset_rate_limits() -> None:
    with _lock:
        _hits.clear()


def client_address(request) -> str:
    """The caller's address. X-Forwarded-For is trusted only for as many proxies as TRUST_PROXY says, counted
    from the right: entries further left are client-supplied and could be forged to dodge the limit."""
    hops = settings.TRUST_PROXY
    forwarded = [part.strip() for part in request.META.get('HTTP_X_FORWARDED_FOR', '').split(',') if part.strip()]
    if hops > 0 and forwarded:
        return forwarded[-hops] if len(forwarded) >= hops else forwarded[0]
    return request.META.get('REMOTE_ADDR', 'unknown')


class AuthRateLimitMiddleware:
    """Sliding-window limit on /api/auth/* (register + login), slowing password guessing and account spam.
    State is in-process: with several workers each has its own budget (documented limitation)."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        limit = settings.AUTH_RATE_LIMIT
        if limit and (request.path == '/api/auth' or request.path.startswith('/api/auth/')):
            retry_after = self._hit(client_address(request), limit['max'], limit['window_seconds'])
            if retry_after:
                response = error_response(AppError('RATE_LIMITED', 'Too many attempts. Please try again later.'))
                response['Retry-After'] = str(retry_after)
                return response
        return self.get_response(request)

    @staticmethod
    def _hit(key: str, maximum: int, window: float) -> int:
        """Records a request. Returns 0 if allowed, else the seconds until the oldest hit leaves the window."""
        now = monotonic()
        with _lock:
            recent = [t for t in _hits[key] if now - t < window]
            if len(recent) >= maximum:
                _hits[key] = recent
                return max(1, math.ceil(window - (now - recent[0])))
            recent.append(now)
            _hits[key] = recent
            return 0
