class ProviderUnavailable(Exception):
    """A data service failed, refused the request or took too long."""


class NoRouteFound(Exception):
    """The routing service works, but trucks can't drive between these places."""
