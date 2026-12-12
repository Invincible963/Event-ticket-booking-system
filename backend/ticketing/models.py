from django.db import models
from django.db.models import Q
from django.db.models.functions import Lower


class User(models.Model):
    ROLES = [('user', 'user'), ('admin', 'admin')]

    name = models.CharField(max_length=100)
    email = models.CharField(max_length=254, unique=True)  # stored lower-cased
    password_hash = models.CharField(max_length=255)
    role = models.CharField(max_length=10, choices=ROLES, default='user')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'users'
        constraints = [models.CheckConstraint(condition=Q(role__in=['user', 'admin']), name='users_role_valid')]


class EventQuerySet(models.QuerySet):
    """Query helpers play the part of the repository layer (ADR-6)."""

    def upcoming(self, now):
        return self.filter(starts_at__gt=now)

    def search(self, f: dict):
        qs = self
        if f.get('q'):
            q = f['q']
            qs = qs.filter(Q(name__icontains=q) | Q(venue__icontains=q) | Q(code__icontains=q))
        if f.get('name'):
            qs = qs.filter(name__icontains=f['name'])
        if f.get('venue'):
            qs = qs.filter(venue__icontains=f['venue'])
        if f.get('category'):
            qs = qs.filter(category__iexact=f['category'])
        if f.get('from'):
            qs = qs.filter(starts_at__gte=f['from'])
        if f.get('to'):
            qs = qs.filter(starts_at__lte=f['to'])
        if f.get('minPriceCents') is not None:
            qs = qs.filter(price_cents__gte=f['minPriceCents'])
        if f.get('maxPriceCents') is not None:
            qs = qs.filter(price_cents__lte=f['maxPriceCents'])
        return qs.order_by('starts_at', 'id')

    def reserve_seats(self, event_id: int, tickets: int, now) -> bool:
        """Atomically take `tickets` seats if the event is still upcoming and has enough left.

        One conditional UPDATE keeps `seats_available >= 0` true regardless of interleaving.
        """
        changed = self.filter(id=event_id, seats_available__gte=tickets, starts_at__gt=now).update(
            seats_available=models.F('seats_available') - tickets
        )
        return changed == 1

    def add_seats(self, event_id: int, seats: int) -> None:
        self.filter(id=event_id).update(seats_available=models.F('seats_available') + seats)


class Event(models.Model):
    code = models.CharField(max_length=40)  # unique ignoring case: see the constraint below
    name = models.CharField(max_length=150)
    venue = models.CharField(max_length=150)
    category = models.CharField(max_length=50)
    starts_at = models.DateTimeField(db_index=True)  # stored in UTC
    price_cents = models.PositiveBigIntegerField()  # money is integer minor units (ADR-4)
    seats_available = models.PositiveIntegerField()  # the CHECK (>= 0) is the backstop against overselling
    created_at = models.DateTimeField(auto_now_add=True)

    objects = EventQuerySet.as_manager()

    class Meta:
        db_table = 'events'
        constraints = [models.UniqueConstraint(Lower('code'), name='events_code_unique_ci')]


class Booking(models.Model):
    STATUSES = [('confirmed', 'confirmed'), ('cancelled', 'cancelled')]

    user = models.ForeignKey(User, on_delete=models.PROTECT, related_name='bookings')
    event = models.ForeignKey(Event, on_delete=models.CASCADE, related_name='bookings')
    tickets = models.PositiveIntegerField()
    total_price_cents = models.PositiveBigIntegerField()  # price at booking time x tickets, frozen
    status = models.CharField(max_length=10, choices=STATUSES, default='confirmed')
    booked_at = models.DateTimeField()
    cancelled_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'bookings'
        indexes = [models.Index(fields=['user', '-booked_at'], name='bookings_user_idx')]
        constraints = [
            models.CheckConstraint(condition=Q(tickets__gte=1), name='bookings_tickets_min_1'),
            models.CheckConstraint(condition=Q(status__in=['confirmed', 'cancelled']), name='bookings_status_valid'),
        ]
