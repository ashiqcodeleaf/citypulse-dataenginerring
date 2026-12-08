select
    city_id,
    observed_date,
    count(*) as row_count
from {{ ref('mart_city_daily_summary') }}
group by city_id, observed_date
having count(*) > 1
