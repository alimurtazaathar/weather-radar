"""The one error shape every endpoint returns.

{"error": {"code": "invalid_input", "message": "...", "fields": {"load": ["..."]}}}

`code` is stable for clients. `fields` is empty unless the input was invalid; nested
input uses dotted names, such as `origin.lat`.
"""

import logging
from collections.abc import Mapping
from math import ceil
from typing import Any

from django.http import Http404, HttpRequest, JsonResponse
from rest_framework import exceptions, status
from rest_framework.response import Response
from rest_framework.views import exception_handler as drf_exception_handler

logger = logging.getLogger(__name__)

FieldErrors = dict[str, list[str]]

# Errors about the input as a whole, rather than one field.
WHOLE_INPUT = "input"


class ServiceUnavailable(exceptions.APIException):
    """A data service the request depends on failed."""

    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_detail = "A data service is unavailable. Try again shortly."
    default_code = "service_unavailable"


class NoRoute(exceptions.APIException):
    status_code = status.HTTP_400_BAD_REQUEST
    default_detail = "No truck route found between these places. Try another address."
    default_code = "no_route"


def exception_handler(exc: Exception, context: dict[str, Any]) -> Response | None:
    response = drf_exception_handler(exc, context)
    if response is None:
        return None  # Unexpected: Django logs it and calls server_error.
    if isinstance(exc, exceptions.ValidationError):
        response.data = _body(
            "invalid_input", "Some fields need correcting.", _flatten(exc.detail)
        )
    elif isinstance(exc, exceptions.ParseError):
        response.data = _body("invalid_input", "The request is not valid JSON.")
    elif isinstance(exc, exceptions.Throttled):
        when = _after(response.get("Retry-After"))
        response.data = _body("rate_limited", f"Too many requests. Try again {when}.")
    elif isinstance(exc, exceptions.APIException):
        response.data = _body(str(exc.get_codes()), str(exc.detail))
    else:
        response.data = _body("not_found", "Not found.")
    return response


def not_found(request: HttpRequest, exception: Http404) -> JsonResponse:
    return JsonResponse(_body("not_found", "Not found."), status=404)


def server_error(request: HttpRequest) -> JsonResponse:
    return JsonResponse(
        _body("internal_error", "Something went wrong. Try again."), status=500
    )


def _after(retry_after: str | None) -> str:
    if retry_after is None:
        return "shortly"
    seconds = int(retry_after)
    if seconds > 3600:
        return f"in {ceil(seconds / 3600)} hours"
    if seconds > 60:
        return f"in {ceil(seconds / 60)} minutes"
    return f"in {seconds} seconds"


def _body(code: str, message: str, fields: FieldErrors | None = None) -> dict[str, Any]:
    return {"error": {"code": code, "message": message, "fields": fields or {}}}


def _flatten(detail: Any, path: str = "") -> FieldErrors:
    if isinstance(detail, Mapping):
        items = [
            (path if key == "non_field_errors" else f"{path}.{key}".strip("."), value)
            for key, value in detail.items()
        ]
    elif isinstance(detail, list) and any(
        isinstance(d, Mapping | list) for d in detail
    ):
        items = [(f"{path}.{i}".strip("."), value) for i, value in enumerate(detail)]
    else:
        messages = detail if isinstance(detail, list) else [detail]
        return {path or WHOLE_INPUT: [str(m) for m in messages]} if messages else {}
    return {
        name: errors
        for item_path, value in items
        for name, errors in _flatten(value, item_path).items()
    }
