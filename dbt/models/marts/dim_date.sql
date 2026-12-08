select distinct
    observed_date as date_key,
    cast(extract(year from observed_date) as integer) as year,
    cast(extract(month from observed_date) as integer) as month,
    strftime(observed_date, '%B') as month_name,
    cast(extract(isodow from observed_date) as integer) as day_of_week,
    strftime(observed_date, '%A') as day_name,
    case
        when extract(isodow from observed_date) in (6, 7) then true
        else false
    end as is_weekend
from {{ ref('stg_weather_air_quality') }}
order by date_key
