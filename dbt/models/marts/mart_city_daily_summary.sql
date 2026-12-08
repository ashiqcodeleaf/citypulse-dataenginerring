select
    f.city_id,
    c.city_name,
    c.region,
    f.observed_date,
    count(*) as hours_observed,
    round(avg(f.us_aqi), 2) as avg_aqi,
    max(f.us_aqi) as max_aqi,
    min(f.us_aqi) as min_aqi,
    round(avg(f.pm2_5_ugm3), 2) as avg_pm2_5,
    round(max(f.pm2_5_ugm3), 2) as max_pm2_5,
    round(avg(f.pm10_ugm3), 2) as avg_pm10,
    round(avg(f.temperature_c), 2) as avg_temp_c,
    round(avg(f.relative_humidity_pct), 2) as avg_humidity_pct,
    round(avg(f.wind_speed_kmh), 2) as avg_wind_speed_kmh,
    sum(case when f.us_aqi > 150 then 1 else 0 end) as unhealthy_hours,
    sum(case when f.is_aqi_anomaly then 1 else 0 end) as anomaly_hours,
    dense_rank() over (
        partition by f.observed_date
        order by avg(f.us_aqi) desc
    ) as daily_aqi_rank
from {{ ref('fct_hourly_air_quality') }} as f
inner join {{ ref('dim_city') }} as c
    on f.city_id = c.city_id
group by
    f.city_id,
    c.city_name,
    c.region,
    f.observed_date
order by
    f.observed_date desc,
    avg_aqi desc
