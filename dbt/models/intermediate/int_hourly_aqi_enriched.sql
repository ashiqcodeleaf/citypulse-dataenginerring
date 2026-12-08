with windowed as (
    select
        observation_id,
        city_id,
        observed_at_utc,
        observed_date,
        observed_hour_utc,
        temperature_c,
        relative_humidity_pct,
        wind_speed_kmh,
        pm2_5_ugm3,
        pm10_ugm3,
        us_aqi,
        ingested_at_utc,
        round(
            avg(us_aqi) over (
                partition by city_id
                order by observed_at_utc
                rows between 23 preceding and current row
            ),
            2
        ) as rolling_24h_avg_aqi,
        round(
            avg(us_aqi) over (
                partition by city_id
                order by observed_at_utc
                rows between 167 preceding and current row
            ),
            2
        ) as rolling_7d_avg_aqi,
        stddev_samp(us_aqi) over (
            partition by city_id
            order by observed_at_utc
            rows between 167 preceding and current row
        ) as rolling_7d_std_aqi,
        lag(us_aqi) over (
            partition by city_id
            order by observed_at_utc
        ) as prev_hour_aqi
    from {{ ref('stg_weather_air_quality') }}
)

select
    observation_id,
    city_id,
    observed_at_utc,
    observed_date,
    observed_hour_utc,
    temperature_c,
    relative_humidity_pct,
    wind_speed_kmh,
    pm2_5_ugm3,
    pm10_ugm3,
    us_aqi,
    case
        when us_aqi <= 50 then 'Good'
        when us_aqi <= 100 then 'Moderate'
        when us_aqi <= 150 then 'Unhealthy for Sensitive Groups'
        when us_aqi <= 200 then 'Unhealthy'
        when us_aqi <= 300 then 'Very Unhealthy'
        else 'Hazardous'
    end as aqi_category,
    rolling_24h_avg_aqi,
    rolling_7d_avg_aqi,
    us_aqi - prev_hour_aqi as aqi_hourly_delta,
    case
        when rolling_7d_std_aqi is not null and rolling_7d_std_aqi > 0
            then round((us_aqi - rolling_7d_avg_aqi) / rolling_7d_std_aqi, 2)
        else 0.0
    end as aqi_z_score,
    case
        when
            rolling_7d_std_aqi is not null
            and rolling_7d_std_aqi > 0
            and (us_aqi - rolling_7d_avg_aqi) / rolling_7d_std_aqi >= 2.0
            then true
        else false
    end as is_aqi_anomaly,
    ingested_at_utc
from windowed
