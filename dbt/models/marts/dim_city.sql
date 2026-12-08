select
    city_id,
    city_name,
    state,
    region,
    cast(latitude as double) as latitude,
    cast(longitude as double) as longitude,
    cast(population_millions as double) as population_millions,
    climate_zone
from {{ ref('cities_metadata') }}
