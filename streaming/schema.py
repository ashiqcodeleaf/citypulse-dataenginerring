"""Pydantic data contract for real-time CityPulse air quality events."""
import datetime as dt

from pydantic import BaseModel, Field, field_validator


class SensorEvent(BaseModel):
    """Validated streaming sensor payload emitted to Kafka/Redpanda."""

    city_id: str = Field(min_length=1)
    observed_at_utc: str
    temperature_c: float = Field(ge=-50.0, le=65.0)
    relative_humidity_pct: int = Field(ge=0, le=100)
    wind_speed_kmh: float = Field(ge=0.0)
    pm2_5_ugm3: float = Field(ge=0.0)
    pm10_ugm3: float = Field(ge=0.0)
    us_aqi: int = Field(ge=0, le=1000)
    source: str = "open-meteo-stream"

    @field_validator("city_id")
    @classmethod
    def normalize_city_id(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if not cleaned:
            raise ValueError("city_id must not be blank")
        return cleaned

    @field_validator("observed_at_utc")
    @classmethod
    def validate_iso_timestamp(cls, value: str) -> str:
        dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
        return value
