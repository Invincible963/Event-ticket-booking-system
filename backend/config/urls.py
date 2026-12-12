"""Route table. Order matters: the catch-all must stay last."""
from django.urls import re_path

from ticketing import views

urlpatterns = [
    re_path(r'^api/health/?$', views.health),
    re_path(r'^api/auth/register/?$', views.register),
    re_path(r'^api/auth/login/?$', views.login),
    re_path(r'^api/events/?$', views.events),
    re_path(r'^api/events/search/?$', views.event_search),  # before <event_id> so "search" is never read as an id
    re_path(r'^api/events/(?P<event_id>[^/]+)/?$', views.event_detail),
    re_path(r'^api/events/(?P<event_id>[^/]+)/add-seats/?$', views.event_add_seats),
    re_path(r'^api/events/(?P<event_id>[^/]+)/book/?$', views.event_book),
    re_path(r'^api/bookings/me/?$', views.my_bookings),
    re_path(r'^api/bookings/(?P<booking_id>[^/]+)/cancel/?$', views.booking_cancel),
    re_path(r'^(?P<path>.*)$', views.not_found),
]
