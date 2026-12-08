-- Current network: stops and routes serving each comuna.
with current_routes as (
    select route_code, content_hash, valid_from from {{ ref('dim_route') }} where is_current
),

stops as (
    select s.route_code, s.stop_code, s.comuna
    from {{ source('silver', 'route_stops') }} s
    join current_routes c
        on c.route_code = s.route_code and c.content_hash = s.content_hash and c.valid_from = s.fetched_date
)

select
    comuna,
    count(distinct stop_code) as stop_count,
    count(distinct route_code) as route_count
from stops
where comuna is not null
group by comuna
