"""The HTTP edge: JSON body parsing, bearer authentication, role checks and the error envelope.

Handlers are plain functions `handler(request, ctx, **url_kwargs) -> (status, data)`. `endpoint()` wraps a
method table into a Django view, so handlers stay thin and never build responses or catch errors themselves.
"""
import json
import logging
from collections.abc import Callable

from django.core.exceptions import RequestDataTooBig
from django.http import HttpResponse, JsonResponse

from .errors import AppError
from .services import auth_service
from .services.auth_service import AuthContext

logger = logging.getLogger(__name__)

Handler = Callable[..., tuple[int, object]]


def error_response(err: AppError) -> JsonResponse:
    body = {'code': err.code, 'message': err.message}
    if err.details:
        body['details'] = err.details
    return JsonResponse({'error': body}, status=err.status)


def _reject_constant(name: str):
    raise ValueError(f'{name} is not valid JSON')  # NaN / Infinity


def json_body(request):
    """The decoded JSON body ({} when empty). Oversized -> 413, malformed -> 400."""
    try:
        raw = request.body
    except RequestDataTooBig:
        raise AppError('PAYLOAD_TOO_LARGE', 'Request body is too large.') from None
    if not raw.strip():
        return {}
    try:
        return json.loads(raw, parse_constant=_reject_constant)
    except (ValueError, RecursionError):
        raise AppError('VALIDATION_FAILED', 'Request body is not valid JSON.') from None


def authenticate(request) -> AuthContext:
    """Requires `Authorization: Bearer <jwt>` and returns the verified identity."""
    scheme, _, token = request.META.get('HTTP_AUTHORIZATION', '').partition(' ')
    if scheme != 'Bearer' or not token:
        raise AppError('UNAUTHENTICATED', 'Authentication required.')
    return auth_service.verify_token(token)


def parse_id(raw: str) -> int:
    """URL ids that are not positive integers cannot match a row."""
    if not raw.isascii() or not raw.isdigit() or int(raw) < 1:
        raise AppError('NOT_FOUND', 'Resource not found.')
    return int(raw)


def endpoint(methods: dict[str, tuple[str | None, Handler]], protected: bool = True):
    """Build a view from `{METHOD: (required_role, handler)}`.

    `protected` views authenticate before anything else (so an unauthenticated caller learns nothing about
    which routes or methods exist). A role of 'admin' additionally demands an administrator token.
    """

    def view(request, **kwargs):
        try:
            ctx = authenticate(request) if protected else None
            entry = methods.get(request.method)
            if entry is None:
                raise AppError('NOT_FOUND', 'Route not found.')
            role, handler = entry
            if role == 'admin' and (ctx is None or ctx.role != 'admin'):
                raise AppError('FORBIDDEN', 'Administrator access required.')
            status, data = handler(request, ctx, **kwargs)
            if status == 204:
                return HttpResponse(status=204)
            return JsonResponse(data, status=status, safe=False)
        except AppError as err:
            return error_response(err)
        except Exception:  # never leak internals to the client
            logger.exception('Unhandled error')
            return error_response(AppError('INTERNAL_ERROR', 'Something went wrong.'))

    return view
