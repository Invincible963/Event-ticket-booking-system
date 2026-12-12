from datetime import timedelta
from urllib.parse import urlencode

from ticketing.models import Booking, Event, User

from .helpers import ApiTestCase, iso


class EventTestCase(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.admin = self.admin_token()
        self.user = self.user_token()

    def at(self, days: float, hours: float = 0) -> str:
        return iso(self.now + timedelta(days=days, hours=hours))

    def search(self, token=None, **params):
        return self.call('GET', '/api/events/search?' + urlencode(params), token=token or self.user)

    def codes(self, response):
        return [e['code'] for e in response.data]


class EventAccessTests(EventTestCase):
    def test_every_event_route_requires_a_token(self):
        routes = [('GET', '/api/events'), ('GET', '/api/events/search'), ('POST', '/api/events'), ('PUT', '/api/events/1'),
                  ('DELETE', '/api/events/1'), ('POST', '/api/events/1/add-seats')]
        for method, path in routes:
            with self.subTest(f'{method} {path}'):
                response = self.call(method, path)
                self.assertEqual(response.status_code, 401)
                self.assertEqual(response.data['error']['code'], 'UNAUTHENTICATED')

    def test_mutating_routes_are_admin_only(self):
        event = self.create_event(self.admin)
        routes = [('POST', '/api/events', self.valid_event()), ('PUT', f"/api/events/{event['id']}", self.valid_event()),
                  ('DELETE', f"/api/events/{event['id']}", None), ('POST', f"/api/events/{event['id']}/add-seats", {'seats': 5})]
        for method, path, body in routes:
            with self.subTest(f'{method} {path}'):
                response = self.call(method, path, body, self.user)
                self.assertEqual(response.status_code, 403)
                self.assertEqual(response.data['error']['code'], 'FORBIDDEN')
        self.assertEqual(Event.objects.count(), 1)


class CreateEventTests(EventTestCase):
    def test_admin_creates_an_event(self):
        body = self.valid_event(code='JAZZ-1', price=199.99, seatsAvailable=250)
        response = self.call('POST', '/api/events', body, self.admin)
        self.assertEqual(response.status_code, 201)
        self.assertEqual(
            response.data,
            {'id': response.data['id'], 'code': 'JAZZ-1', 'name': 'Midnight Jazz', 'venue': 'Blue Note Hall', 'category': 'concert',
             'startsAt': body['startsAt'], 'price': 199.99, 'seatsAvailable': 250},
        )
        self.assertEqual(Event.objects.get(code='JAZZ-1').price_cents, 19999)  # money is stored as integer cents

    def test_whole_prices_come_back_as_plain_numbers(self):
        self.assertEqual(self.create_event(self.admin, price=45)['price'], 45)
        self.assertEqual(self.create_event(self.admin, price=0)['price'], 0)

    def test_dates_with_an_offset_are_normalised_to_utc(self):
        event = self.create_event(self.admin, startsAt='2030-01-08T17:30:00+05:30')
        self.assertEqual(event['startsAt'], '2030-01-08T12:00:00.000Z')

    def test_a_sold_out_event_can_be_created(self):
        self.assertEqual(self.create_event(self.admin, seatsAvailable=0)['seatsAvailable'], 0)

    def test_unknown_fields_are_ignored(self):
        event = self.create_event(self.admin, id=999, bookings=[1], isAdmin=True)
        self.assertNotEqual(event['id'], 999)

    def test_rejects_invalid_input(self):
        cases = {
            'missing code': {'code': ''}, 'blank name': {'name': '   '}, 'missing venue': {'venue': None}, 'missing category': {'category': ''},
            'code too long': {'code': 'c' * 41}, 'name too long': {'name': 'n' * 151},
            'negative price': {'price': -1}, 'three decimals': {'price': 10.123}, 'price as string': {'price': '10'},
            'price as boolean': {'price': True}, 'price too large': {'price': 1_000_001},
            'negative seats': {'seatsAvailable': -1}, 'fractional seats': {'seatsAvailable': 2.5}, 'seats as string': {'seatsAvailable': '5'},
            'seats as boolean': {'seatsAvailable': True}, 'too many seats': {'seatsAvailable': 1_000_001},
            'date without timezone': {'startsAt': '2030-02-01T10:00:00'}, 'date only': {'startsAt': '2030-02-01'},
            'not a date': {'startsAt': 'tomorrow'}, 'date as number': {'startsAt': 1893456000},
        }
        for label, override in cases.items():
            with self.subTest(label):
                response = self.call('POST', '/api/events', self.valid_event(**override), self.admin)
                self.assertEqual(response.status_code, 400, response.content)
                self.assertEqual(response.data['error']['code'], 'VALIDATION_FAILED')
        self.assertEqual(Event.objects.count(), 0)

    def test_missing_required_fields_are_all_reported(self):
        response = self.call('POST', '/api/events', {}, self.admin)
        fields = {d['field'] for d in response.data['error']['details']}
        self.assertEqual(fields, {'code', 'name', 'venue', 'category', 'startsAt', 'price', 'seatsAvailable'})

    def test_event_codes_are_unique(self):
        self.create_event(self.admin, code='DUP-1')
        response = self.call('POST', '/api/events', self.valid_event(code='DUP-1'), self.admin)
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.data['error']['code'], 'DUPLICATE_EVENT_CODE')
        self.assertEqual(Event.objects.count(), 1)


    def test_event_codes_are_unique_ignoring_case(self):
        self.create_event(self.admin, code='Jazz-1')
        response = self.call('POST', '/api/events', self.valid_event(code='JAZZ-1'), self.admin)
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.data['error']['code'], 'DUPLICATE_EVENT_CODE')

    def test_the_database_itself_enforces_case_insensitive_code_uniqueness(self):
        from django.db import IntegrityError, transaction

        self.create_event(self.admin, code='Jazz-1')
        with self.assertRaises(IntegrityError), transaction.atomic():
            Event.objects.create(code='jazz-1', name='x', venue='x', category='x', starts_at=self.now, price_cents=0, seats_available=0)


class ListEventsTests(EventTestCase):
    def test_lists_only_upcoming_events_soonest_first(self):
        self.create_event(self.admin, code='LATE', startsAt=self.at(10))
        self.create_event(self.admin, code='SOON', startsAt=self.at(2))
        self.create_event(self.admin, code='PAST', startsAt=self.at(-1))
        self.create_event(self.admin, code='NOW', startsAt=self.at(0))  # already started: not "upcoming"
        response = self.call('GET', '/api/events', token=self.user)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.codes(response), ['SOON', 'LATE'])

    def test_sold_out_events_are_still_listed_with_zero_seats(self):
        self.create_event(self.admin, code='FULL', seatsAvailable=0)
        event = self.call('GET', '/api/events', token=self.user).data[0]
        self.assertEqual((event['code'], event['seatsAvailable']), ('FULL', 0))

    def test_empty_list(self):
        self.assertEqual(self.call('GET', '/api/events', token=self.user).data, [])


class SearchEventsTests(EventTestCase):
    def setUp(self):
        super().setUp()
        e = self.create_event
        e(self.admin, code='JAZ-1', name='Midnight Jazz', venue='Blue Note Hall', category='concert', price=45, startsAt=self.at(3))
        e(self.admin, code='TEC-1', name='Web Summit', venue='Grand Centre', category='Conference', price=200, startsAt=self.at(5))
        e(self.admin, code='SPT-1', name='City Derby', venue='Riverside Stadium', category='sports', price=35.5, startsAt=self.at(9))
        e(self.admin, code='OLD-1', name='Old Jazz Night', venue='Blue Note Hall', category='concert', price=10, startsAt=self.at(-2))

    def test_no_filters_returns_all_upcoming(self):
        self.assertEqual(self.codes(self.search()), ['JAZ-1', 'TEC-1', 'SPT-1'])

    def test_free_text_matches_name_venue_or_code_case_insensitively(self):
        self.assertEqual(self.codes(self.search(q='jazz')), ['JAZ-1'])  # past "Old Jazz Night" is excluded
        self.assertEqual(self.codes(self.search(q='RIVERSIDE')), ['SPT-1'])
        self.assertEqual(self.codes(self.search(q='tec-1')), ['TEC-1'])

    def test_filters_by_name_venue_and_category(self):
        self.assertEqual(self.codes(self.search(name='summit')), ['TEC-1'])
        self.assertEqual(self.codes(self.search(venue='blue note')), ['JAZ-1'])
        self.assertEqual(self.codes(self.search(category='CONFERENCE')), ['TEC-1'])
        self.assertEqual(self.codes(self.search(category='conf')), [])  # category is an exact (case-insensitive) match

    def test_filters_by_date_range_inclusively(self):
        self.assertEqual(self.codes(self.search(**{'from': self.at(5), 'to': self.at(9)})), ['TEC-1', 'SPT-1'])
        self.assertEqual(self.codes(self.search(**{'from': self.at(4)})), ['TEC-1', 'SPT-1'])
        self.assertEqual(self.codes(self.search(to=self.at(4))), ['JAZ-1'])

    def test_filters_by_price_range_inclusively(self):
        self.assertEqual(self.codes(self.search(minPrice='35.5', maxPrice='45')), ['JAZ-1', 'SPT-1'])
        self.assertEqual(self.codes(self.search(minPrice='100')), ['TEC-1'])
        self.assertEqual(self.codes(self.search(maxPrice='40')), ['SPT-1'])

    def test_filters_combine_with_and(self):
        self.assertEqual(self.codes(self.search(category='concert', maxPrice='100', q='note')), ['JAZ-1'])
        self.assertEqual(self.codes(self.search(category='sports', minPrice='100')), [])

    def test_wildcards_in_user_text_match_literally(self):
        self.assertEqual(self.codes(self.search(q='%')), [])
        self.assertEqual(self.codes(self.search(q='_')), [])

    def test_rejects_invalid_filters(self):
        bad = [{'minPrice': 'abc'}, {'maxPrice': '-5'}, {'minPrice': '50', 'maxPrice': '10'}, {'from': 'yesterday'},
               {'from': '2030-01-01'}, {'from': self.at(9), 'to': self.at(2)}, {'q': 'x' * 151}]
        for params in bad:
            with self.subTest(params):
                response = self.search(**params)
                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.data['error']['code'], 'VALIDATION_FAILED')

    def test_repeated_parameters_are_rejected_not_guessed(self):
        response = self.call('GET', '/api/events/search?q=a&q=b', token=self.user)
        self.assertEqual(response.status_code, 400)


class UpdateEventTests(EventTestCase):
    def test_admin_replaces_an_event(self):
        event = self.create_event(self.admin, code='ORIG')
        body = self.valid_event(code='ORIG', name='Renamed', price=12.5, seatsAvailable=7)
        response = self.call('PUT', f"/api/events/{event['id']}", body, self.admin)
        self.assertEqual(response.status_code, 200)
        self.assertEqual((response.data['id'], response.data['name'], response.data['price'], response.data['seatsAvailable']),
                         (event['id'], 'Renamed', 12.5, 7))
        self.assertEqual(Event.objects.get(id=event['id']).name, 'Renamed')

    def test_can_change_the_code_to_an_unused_one(self):
        event = self.create_event(self.admin, code='A-1')
        response = self.call('PUT', f"/api/events/{event['id']}", self.valid_event(code='A-2'), self.admin)
        self.assertEqual(response.data['code'], 'A-2')

    def test_cannot_take_another_events_code(self):
        self.create_event(self.admin, code='TAKEN')
        other = self.create_event(self.admin, code='MINE')
        response = self.call('PUT', f"/api/events/{other['id']}", self.valid_event(code='TAKEN'), self.admin)
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.data['error']['code'], 'DUPLICATE_EVENT_CODE')
        self.assertEqual(Event.objects.get(id=other['id']).code, 'MINE')
        self.assertEqual(self.call('PUT', f"/api/events/{other['id']}", self.valid_event(code='taken'), self.admin).status_code, 409)

    def test_unknown_or_malformed_ids_are_not_found(self):
        for raw_id in ('9999', '0', 'abc', '-1', '1.5'):
            with self.subTest(raw_id):
                response = self.call('PUT', f'/api/events/{raw_id}', self.valid_event(), self.admin)
                self.assertEqual(response.status_code, 404)
                self.assertEqual(response.data['error']['code'], 'NOT_FOUND')

    def test_invalid_body_is_rejected(self):
        event = self.create_event(self.admin)
        response = self.call('PUT', f"/api/events/{event['id']}", self.valid_event(price=-5), self.admin)
        self.assertEqual(response.status_code, 400)


class DeleteEventTests(EventTestCase):
    def book(self, event_id, status='confirmed'):
        user = User.objects.get(email='user@example.com')
        event = Event.objects.get(id=event_id)
        return Booking.objects.create(user=user, event=event, tickets=1, total_price_cents=event.price_cents, status=status, booked_at=self.now)

    def test_admin_deletes_an_event(self):
        event = self.create_event(self.admin)
        response = self.call('DELETE', f"/api/events/{event['id']}", token=self.admin)
        self.assertEqual(response.status_code, 204)
        self.assertEqual(response.content, b'')
        self.assertFalse(Event.objects.filter(id=event['id']).exists())

    def test_unknown_event_is_not_found(self):
        self.assertEqual(self.call('DELETE', '/api/events/9999', token=self.admin).status_code, 404)

    def test_an_event_with_confirmed_bookings_cannot_be_deleted(self):
        event = self.create_event(self.admin)
        self.book(event['id'])
        response = self.call('DELETE', f"/api/events/{event['id']}", token=self.admin)
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.data['error']['code'], 'EVENT_HAS_BOOKINGS')
        self.assertTrue(Event.objects.filter(id=event['id']).exists())

    def test_cancelled_bookings_do_not_block_deletion_and_are_removed(self):
        event = self.create_event(self.admin)
        self.book(event['id'], status='cancelled')
        self.assertEqual(self.call('DELETE', f"/api/events/{event['id']}", token=self.admin).status_code, 204)
        self.assertEqual(Booking.objects.count(), 0)


class AddSeatsTests(EventTestCase):
    def test_admin_adds_seats(self):
        event = self.create_event(self.admin, seatsAvailable=10)
        response = self.call('POST', f"/api/events/{event['id']}/add-seats", {'seats': 15}, self.admin)
        self.assertEqual(response.status_code, 200)
        self.assertEqual((response.data['id'], response.data['seatsAvailable']), (event['id'], 25))
        self.assertEqual(Event.objects.get(id=event['id']).seats_available, 25)

    def test_can_reopen_a_sold_out_event(self):
        event = self.create_event(self.admin, seatsAvailable=0)
        self.assertEqual(self.call('POST', f"/api/events/{event['id']}/add-seats", {'seats': 1}, self.admin).data['seatsAvailable'], 1)

    def test_rejects_invalid_seat_counts(self):
        event = self.create_event(self.admin, seatsAvailable=10)
        for seats in (0, -3, 1.5, '5', None, True, 1_000_001):
            with self.subTest(seats):
                response = self.call('POST', f"/api/events/{event['id']}/add-seats", {'seats': seats}, self.admin)
                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.data['error']['code'], 'VALIDATION_FAILED')
        self.assertEqual(Event.objects.get(id=event['id']).seats_available, 10)

    def test_missing_body_is_rejected(self):
        event = self.create_event(self.admin)
        self.assertEqual(self.call('POST', f"/api/events/{event['id']}/add-seats", None, self.admin).status_code, 400)

    def test_unknown_event_is_not_found(self):
        self.assertEqual(self.call('POST', '/api/events/9999/add-seats', {'seats': 5}, self.admin).status_code, 404)
