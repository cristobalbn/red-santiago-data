-- One row per route version with what changed compared to the previous one.
with versions as (
    select
        *,
        lag(content_hash) over (partition by route_code order by fetched_date) as prev_hash,
        lag(operator_id) over (partition by route_code order by fetched_date) as prev_operator_id,
        lag(stops_fingerprint) over (partition by route_code order by fetched_date) as prev_stops,
        lag(shape_fingerprint) over (partition by route_code order by fetched_date) as prev_shape,
        lag(schedule_fingerprint) over (partition by route_code order by fetched_date) as prev_schedule
    from {{ ref('stg_route_versions') }}
)

select
    route_code,
    fetched_date as change_date,
    content_hash,
    prev_hash as previous_content_hash,
    case when prev_hash is null then 'new' else 'changed' end as change_type,
    prev_hash is not null and operator_id is distinct from prev_operator_id as operator_changed,
    prev_hash is not null and stops_fingerprint is distinct from prev_stops as stops_changed,
    prev_hash is not null and shape_fingerprint is distinct from prev_shape as shape_changed,
    prev_hash is not null and schedule_fingerprint is distinct from prev_schedule as schedule_changed
from versions
