"""Uses the database without depending on it."""

import logging
import os
import socket
import threading
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager

import psycopg
from django.db import DEFAULT_DB_ALIAS, Error, connection, connections, transaction
from django.db.backends.base.base import BaseDatabaseWrapper

logger = logging.getLogger(__name__)

# After a failure, requests go on without the database for this long instead of each
# waiting for it to fail again.
_PAUSE_S = 30
_paused_until = 0.0

# A little longer than the server's own limit, which leaves the connection usable.
_TIME_LIMIT_S = 3


def attempt[T](work: Callable[[], T]) -> T | None:
    """Runs `work` in one transaction. None if the database is unavailable."""
    global _paused_until
    if time.monotonic() < _paused_until:
        return None
    try:
        with _time_limit(), transaction.atomic():
            if connection.vendor == "postgresql":
                with connection.cursor() as cursor:
                    # Set per transaction, because the pooler shares connections.
                    cursor.execute("SET LOCAL statement_timeout = '2s'")
            return work()
    except Error as error:
        # The message can name the host and user, so log only the type.
        logger.warning("Going on without the database: %s", type(error).__name__)
        _paused_until = time.monotonic() + _PAUSE_S
        return None


def is_reachable() -> bool:
    """Asks the database, even while requests go on without it."""
    try:
        with _time_limit(), connection.cursor() as cursor:
            cursor.execute("SELECT 1")
    except Error as error:
        logger.warning("Database unreachable: %s", type(error).__name__)
        return False
    return True


@contextmanager
def _time_limit() -> Iterator[None]:
    """Makes work on a server that stopped answering fail with a database `Error`.

    The driver itself only limits connecting, and waits for an answer forever.
    """
    if connection.vendor != "postgresql":
        yield
        return
    # `connection` would give the watching thread a connection of its own.
    wrapper = connections[DEFAULT_DB_ALIAS]
    done = threading.Event()
    late = threading.Event()

    def watch() -> None:
        wait_s: float = _TIME_LIMIT_S
        while not done.wait(wait_s):
            late.set()
            # Again until the work ends, as it may still be connecting.
            _cut_off(wrapper)
            wait_s = 0.1

    watcher = threading.Thread(target=watch, daemon=True)
    watcher.start()
    try:
        yield
    finally:
        done.set()
        watcher.join()
        if late.is_set():
            wrapper.close()


def _cut_off(wrapper: BaseDatabaseWrapper) -> None:
    """Ends the connection under the thread that is waiting for it to answer."""
    try:
        # A copy, so that the driver's own socket stays open until it closes it.
        with socket.socket(fileno=os.dup(wrapper.connection.fileno())) as copy:
            copy.shutdown(socket.SHUT_RDWR)
    except AttributeError, OSError, psycopg.Error:
        pass  # Not connected yet, or no longer.
