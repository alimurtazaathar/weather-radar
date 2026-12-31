"""Settings for automated tests: never the real database or keys."""

from config.settings import *  # noqa: F403

DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}}
TOMTOM_API_KEY = "test-routing-key"
CLIENT_HASH_KEY = "test-hash-key"
