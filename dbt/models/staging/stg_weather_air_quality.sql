select
    md5(
        lower(trim(city))
        || '|'
        || strftime(time at time zone 'UTC', '%Y-%m-%dT%H:%M:%SZ')
    ) as observation_id,
    lower(trim(city)) as city_id,
    cast(time at time zone 'UTC' as timestamp) as observed_at_utc,
    cast(date as date) as observed_date,
    cast(extract(hour from (time at time zone 'UTC')) as integer) as observed_hour_utc,
    cast(temperature_2m as double) as temperature_c,
    cast(relative_humidity_2m as integer) as relative_humidity_pct,
    cast(wind_speed_10m as double) as wind_speed_kmh,
    cast(pm2_5 as double) as pm2_5_ugm3,
    cast(pm10 as double) as pm10_ugm3,
    cast(us_aqi as integer) as us_aqi,
    cast(_ingested_at as timestamptz) as ingested_at_utc
from {{ source('bronze', 'weather_air_quality') }}
qualify row_number() over (
    partition by lower(trim(city)), time
    order by _ingested_at desc
) = 1
