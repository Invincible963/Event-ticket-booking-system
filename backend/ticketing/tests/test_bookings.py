import json
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

from django.db import connections
from django.test import Client

from ticketing.models import Booking, Event, User

from .helpers import ApiTestCase, ApiTransactionTestCase, iso, sign_token


class BookingTestCase(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.admin = self.admin_token()
        self.user = self.user_token('user@example.com')
        self.other = self.user_token('other@example.com')
        self.event = self.create_event(self.admin, code='SHOW-1', price=45.5, seatsAvailable=10)

    def book(self, tickets, token=None, event_id=None):
        return self.call('POST', f"/api/events/{event_id or self.event['id']}/book", {'tickets': tickets}, token or self.user)

    def seats(self, event_id=None) -> int:
        return Event.objects.get(id=event_id or self.event['id']).seats_available

    def cancel(self, booking_id, token=None):
        return self.call('POST', f'/api/bookings/{booking_id}/cancel', token=token or self.user)


class BookTicketsTests(BookingTestCase):
    def test_requires_authentication(self):
        response = self.call('POST', f"/api/events/{self.event['id']}/book", {'tickets': 1})
        self.assertEqual(response.status_code, 401)

    def test_books_tickets_and_reduces_seats(self):
        response = self.book(3)
        self.assertEqual(response.status_code, 201)
        booking = response.data
        self.assertEqual(
            booking,
            {'id': booking['id'], 'userId': User.objects.get(email='user@example.com').id, 'eventId': self.event['id'], 'tickets': 3,
             'totalPrice': 136.5, 'status': 'confirmed', 'bookedAt': iso(self.now), 'cancelledAt': None},
        )
        self.assertEqual(self.seats(), 7)

    def test_total_is_exact_for_prices_that_floats_cannot_represent(self):
        event = self.create_event(self.admin, price=19.99, seatsAvailable=10)
        self.assertEqual(self.book(3, event_id=event['id']).data['totalPrice'], 59.97)

    def test_can_book_exactly_the_remaining_seats(self):
        self.assertEqual(self.book(10).status_code, 201)
        self.assertEqual(self.seats(), 0)

    def test_total_uses_the_price_at_booking_time(self):
        self.book(2)
        body = self.valid_event(code='SHOW-1', price=100, seatsAvailable=8)
        self.assertEqual(self.call('PUT', f"/api/events/{self.event['id']}", body, self.admin).status_code, 200)
        mine = self.call('GET', '/api/bookings/me', token=self.user).data
        self.assertEqual(mine[0]['totalPrice'], 91)  # 2 x 45.50, not 2 x 100

    def test_rejects_invalid_ticket_counts_without_touching_seats(self):
        for tickets in (0, -1, 1.5, '2', None, True, [], {}):
            with self.subTest(tickets):
                response = self.book(tickets)
                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.data['error']['code'], 'INVALID_TICKET_COUNT')
        self.assertEqual(self.call('POST', f"/api/events/{self.event['id']}/book", None, self.user).status_code, 400)
        self.assertEqual(self.seats(), 10)
        self.assertEqual(Booking.objects.count(), 0)

    def test_whole_numbers_written_with_a_decimal_point_are_accepted(self):
        self.assertEqual(self.book(2.0).status_code, 201)

    def test_rejects_more_tickets_than_seats_left(self):
        response = self.book(11)
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.data['error']['code'], 'INSUFFICIENT_SEATS')
        self.assertIn('10', response.data['error']['message'])
        self.assertEqual(self.seats(), 10)
        self.assertEqual(Booking.objects.count(), 0)

    def test_a_sold_out_event_cannot_be_booked(self):
        self.book(10)
        response = self.book(1, token=self.other)
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.data['error']['code'], 'INSUFFICIENT_SEATS')
        self.assertIn('sold out', response.data['error']['message'])

    def test_absurdly_large_counts_are_a_conflict_not_a_crash(self):
        for tickets in (10**30, 1e21, 2**63):
            with self.subTest(tickets):
                self.assertEqual(self.book(tickets).status_code, 409)
        self.assertEqual(self.seats(), 10)

    def test_cannot_book_an_event_that_has_started(self):
        self.now = self.now + timedelta(days=7)  # exactly the start time
        response = self.book(1)
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.data['error']['code'], 'EVENT_STARTED')
        self.assertEqual(self.seats(), 10)

    def test_can_book_right_up_to_the_start(self):
        self.now = self.now + timedelta(days=7) - timedelta(seconds=1)
        self.assertEqual(self.book(1).status_code, 201)

    def test_unknown_or_malformed_event_ids_are_not_found(self):
        for raw_id in ('9999', '0', 'abc'):
            with self.subTest(raw_id):
                self.assertEqual(self.book(1, event_id=raw_id).status_code, 404)

    def test_booking_one_event_does_not_touch_another(self):
        other_event = self.create_event(self.admin, seatsAvailable=5)
        self.book(2)
        self.assertEqual(self.seats(other_event['id']), 5)


class MyBookingsTests(BookingTestCase):
    def test_requires_authentication(self):
        self.assertEqual(self.call('GET', '/api/bookings/me').status_code, 401)

    def test_empty_when_nothing_booked(self):
        self.assertEqual(self.call('GET', '/api/bookings/me', token=self.user).data, [])

    def test_lists_only_my_bookings_newest_first_with_event_details(self):
        first = self.book(1).data
        self.now = self.now + timedelta(minutes=5)
        second = self.book(2).data
        self.book(1, token=self.other)
        mine = self.call('GET', '/api/bookings/me', token=self.user).data
        self.assertEqual([b['id'] for b in mine], [second['id'], first['id']])
        self.assertEqual(mine[0]['event'], {'id': self.event['id'], 'code': 'SHOW-1', 'name': 'Midnight Jazz', 'venue': 'Blue Note Hall',
                                            'category': 'concert', 'startsAt': self.event['startsAt'], 'price': 45.5})
        self.assertEqual((mine[0]['tickets'], mine[0]['totalPrice'], mine[0]['status']), (2, 91, 'confirmed'))

    def test_can_cancel_flag_tracks_status_and_event_start(self):
        booking = self.book(1).data
        self.assertTrue(self.call('GET', '/api/bookings/me', token=self.user).data[0]['canCancel'])
        self.cancel(booking['id'])
        self.assertFalse(self.call('GET', '/api/bookings/me', token=self.user).data[0]['canCancel'])
        second = self.book(1).data
        self.now = self.now + timedelta(days=8)
        flags = {b['id']: b['canCancel'] for b in self.call('GET', '/api/bookings/me', token=self.user).data}
        self.assertFalse(flags[second['id']])


class CancelBookingTests(BookingTestCase):
    def test_requires_authentication(self):
        self.assertEqual(self.call('POST', '/api/bookings/1/cancel').status_code, 401)

    def test_owner_cancels_and_seats_return(self):
        booking = self.book(4).data
        self.assertEqual(self.seats(), 6)
        response = self.cancel(booking['id'])
        self.assertEqual(response.status_code, 200)
        self.assertEqual((response.data['id'], response.data['status'], response.data['cancelledAt']), (booking['id'], 'cancelled', iso(self.now)))
        self.assertEqual(self.seats(), 10)

    def test_only_the_owner_can_cancel(self):
        booking = self.book(2).data
        for token in (self.other, self.admin):
            with self.subTest(token == self.admin):
                response = self.cancel(booking['id'], token)
                self.assertEqual(response.status_code, 403)
                self.assertEqual(response.data['error']['code'], 'FORBIDDEN')
        self.assertEqual(Booking.objects.get(id=booking['id']).status, 'confirmed')
        self.assertEqual(self.seats(), 8)

    def test_cannot_cancel_twice(self):
        booking = self.book(2).data
        self.cancel(booking['id'])
        response = self.cancel(booking['id'])
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.data['error']['code'], 'ALREADY_CANCELLED')
        self.assertEqual(self.seats(), 10)  # seats were returned once, not twice

    def test_cannot_cancel_after_the_event_started(self):
        booking = self.book(2).data
        self.now = self.now + timedelta(days=7)
        response = self.cancel(booking['id'])
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.data['error']['code'], 'EVENT_STARTED')
        self.assertEqual(Booking.objects.get(id=booking['id']).status, 'confirmed')
        self.assertEqual(self.seats(), 8)

    def test_unknown_or_malformed_booking_ids_are_not_found(self):
        for raw_id in ('9999', '0', 'abc'):
            with self.subTest(raw_id):
                self.assertEqual(self.cancel(raw_id).status_code, 404)

    def test_freed_seats_can_be_booked_again(self):
        booking = self.book(10).data
        self.assertEqual(self.book(1, token=self.other).status_code, 409)
        self.cancel(booking['id'])
        self.assertEqual(self.book(10, token=self.other).status_code, 201)
        self.assertEqual(self.seats(), 0)


class ConcurrencyTests(ApiTransactionTestCase):
    """Real threads against a real file database: seats must never be oversold."""

    def setUp(self):
        super().setUp()
        self.admin = self.admin_token()

    def tokens(self, count):
        users = [User.objects.create(name=f'U{i}', email=f'u{i}@example.com', password_hash='x') for i in range(count)]
        return [sign_token(u.id, 'user') for u in users]

    def fire(self, jobs):
        """Run (path, token) POSTs from separate threads, each with its own client and DB connection."""

        def post(job):
            path, body, token = job
            try:
                response = Client().generic('POST', path, data=json.dumps(body), content_type='application/json', HTTP_AUTHORIZATION=f'Bearer {token}')
                return response.status_code
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=len(jobs)) as pool:
            return list(pool.map(post, jobs))

    def test_parallel_bookings_never_oversell(self):
        event = self.create_event(self.admin, seatsAvailable=10)
        jobs = [(f"/api/events/{event['id']}/book", {'tickets': 1}, t) for t in self.tokens(25)]
        statuses = self.fire(jobs)
        self.assertEqual(statuses.count(201), 10)
        self.assertEqual(statuses.count(409), 15)
        self.assertEqual(Event.objects.get(id=event['id']).seats_available, 0)
        self.assertEqual(Booking.objects.filter(status='confirmed').count(), 10)

    def test_parallel_multi_ticket_bookings_stay_within_capacity(self):
        event = self.create_event(self.admin, seatsAvailable=10)
        jobs = [(f"/api/events/{event['id']}/book", {'tickets': 3}, t) for t in self.tokens(8)]
        statuses = self.fire(jobs)
        self.assertEqual(statuses.count(201), 3)  # 3 x 3 = 9 of 10 seats
        self.assertEqual(Event.objects.get(id=event['id']).seats_available, 1)

    def test_parallel_cancellations_return_seats_exactly_once(self):
        event = self.create_event(self.admin, seatsAvailable=10)
        [token] = self.tokens(1)
        booking = self.call('POST', f"/api/events/{event['id']}/book", {'tickets': 4}, token).data
        statuses = self.fire([(f"/api/bookings/{booking['id']}/cancel", {}, token)] * 10)
        self.assertEqual(statuses.count(200), 1)
        self.assertEqual(statuses.count(409), 9)
        self.assertEqual(Event.objects.get(id=event['id']).seats_available, 10)
