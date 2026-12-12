"""Route handlers: parse and validate input, call a service, return `(status, data)`."""
from . import validation
from .http import endpoint, json_body, parse_id
from .serializers import booking_json, booking_with_event_json, event_json
from .services import auth_service, booking_service, event_service

health = endpoint({'GET': (None, lambda request, ctx: (200, {'status': 'ok'}))}, protected=False)


def _register(request, ctx):
    return 201, auth_service.register(validation.parse_register(json_body(request)))


def _login(request, ctx):
    return 200, auth_service.login(validation.parse_login(json_body(request)))


register = endpoint({'POST': (None, _register)}, protected=False)
login = endpoint({'POST': (None, _login)}, protected=False)


def _list_events(request, ctx):
    return 200, [event_json(e) for e in event_service.list_upcoming()]


def _search_events(request, ctx):
    return 200, [event_json(e) for e in event_service.search(validation.parse_search(request.GET))]


def _create_event(request, ctx):
    return 201, event_json(event_service.create(validation.parse_event(json_body(request))))


def _update_event(request, ctx, event_id):
    event_id = parse_id(event_id)
    return 200, event_json(event_service.update(event_id, validation.parse_event(json_body(request))))


def _delete_event(request, ctx, event_id):
    event_service.delete(parse_id(event_id))
    return 204, None


def _add_seats(request, ctx, event_id):
    seats = validation.parse_add_seats(json_body(request))
    return 200, event_json(event_service.add_seats(parse_id(event_id), seats))


events = endpoint({'GET': ('user', _list_events), 'POST': ('admin', _create_event)})
event_search = endpoint({'GET': ('user', _search_events)})
event_detail = endpoint({'PUT': ('admin', _update_event), 'DELETE': ('admin', _delete_event)})
event_add_seats = endpoint({'POST': ('admin', _add_seats)})


def _book(request, ctx, event_id):
    event_id = parse_id(event_id)
    body = json_body(request)
    tickets = body.get('tickets') if isinstance(body, dict) else None
    return 201, booking_json(booking_service.book(ctx.user_id, event_id, tickets))


def _my_bookings(request, ctx):
    return 200, [booking_with_event_json(b, can_cancel) for b, can_cancel in booking_service.list_for_user(ctx.user_id)]


def _cancel(request, ctx, booking_id):
    return 200, booking_json(booking_service.cancel(ctx.user_id, parse_id(booking_id)))


event_book = endpoint({'POST': ('user', _book)})
my_bookings = endpoint({'GET': ('user', _my_bookings)})
booking_cancel = endpoint({'POST': ('user', _cancel)})


def not_found(request, path=''):
    """Anything unrouted. Under /api (except /api/auth) a caller must log in first, so a missing token
    answers 401 rather than revealing which routes exist; non-API paths and /api/auth/* answer 404 directly."""
    in_auth_area = path == 'api/auth' or path.startswith('api/auth/')
    protected = path.startswith('api') and not in_auth_area
    return endpoint({}, protected=protected)(request)
