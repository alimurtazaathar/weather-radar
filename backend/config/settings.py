import os
import secrets

# Django insists on a key, but nothing here is signed, so each process makes its own.
SECRET_KEY = secrets.token_urlsafe(50)
DEBUG = False
# The host is never used, and Vercel only forwards requests for this project's domains.
ALLOWED_HOSTS = ["*"]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
INSTALLED_APPS = ["rest_framework", "api", "store"]
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.middleware.common.CommonMiddleware",
]
APPEND_SLASH = False
USE_TZ = True
TIME_ZONE = "UTC"

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "HOST": os.environ.get("DB_HOST", "localhost"),
        "PORT": os.environ.get("DB_PORT", "6543"),
        "NAME": os.environ.get("DB_NAME", "postgres"),
        "USER": os.environ.get("DB_USER", ""),
        "PASSWORD": os.environ.get("DB_PASSWORD", ""),
        # The transaction pooler gives each transaction a different server connection,
        # so prepared statements and server-side cursors would break.
        "DISABLE_SERVER_SIDE_CURSORS": True,
        "OPTIONS": {
            "prepare_threshold": None,
            # The lowest allowed. Each of the pooler's addresses is tried this long.
            "connect_timeout": 2,
            # Notices within seconds when the server is gone.
            "keepalives_idle": 3,
            "keepalives_interval": 1,
            "keepalives_count": 2,
            "sslmode": "require",
        },
    }
}

# Client addresses are stored only as hashes made with this. Every server process needs
# the same one, so it reuses a secret they already share.
CLIENT_HASH_KEY = os.environ.get("DB_PASSWORD", "")

TOMTOM_API_KEY = os.environ.get("TOMTOM_API_KEY", "")

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [],
    "DEFAULT_PERMISSION_CLASSES": [],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    "UNAUTHENTICATED_USER": None,
    "EXCEPTION_HANDLER": "api.errors.exception_handler",
}

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "handlers": {"console": {"class": "logging.StreamHandler"}},
    "root": {"handlers": ["console"], "level": "INFO"},
    # At INFO it logs request URLs, which hold the routing key.
    "loggers": {"httpx": {"level": "WARNING"}},
}
