from django.db import models


class StoredForecast(models.Model):
    """One grid cell's hourly forecast, usable until it expires."""

    # The cell's center, as "latitude,longitude".
    cell = models.CharField(max_length=40)
    start = models.DateTimeField()
    end = models.DateTimeField()
    hourly = models.JSONField()
    expires_at = models.DateTimeField(db_index=True)

    class Meta:
        db_table = "weather_aware_forecast"
        constraints = (
            models.UniqueConstraint(
                fields=["cell", "start"], name="weather_aware_forecast_cell_start"
            ),
        )


class RequestCount(models.Model):
    """How often one client used one endpoint in the current window of time."""

    # The limit's name and a keyed hash of the client's address.
    client = models.CharField(max_length=100, primary_key=True)
    requests = models.IntegerField()
    # Unix seconds.
    window_ends = models.BigIntegerField(db_index=True)

    class Meta:
        db_table = "weather_aware_request_count"
