from django.urls import path

from api import views

urlpatterns = [
    path("health", views.health),
    path("places", views.places),
    path("trips", views.trips),
]
