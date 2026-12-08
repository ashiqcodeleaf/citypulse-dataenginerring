select
    observation_id,
    city_id,
    observed_at_utc,
    us_aqi,
    pm2_5_ugm3,
    relative_humidity_pct,
    temperature_c
from {{ ref('fct_hourly_air_quality') }}
where
    us_aqi < 0
    or us_aqi > 1000
    or pm2_5_ugm3 < 0
    or relative_humidity_pct < 0
    or relative_humidity_pct > 100
    or temperature_c < -50
    or temperature_c > 65
