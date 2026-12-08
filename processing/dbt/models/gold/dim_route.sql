-- SCD type 2: one row per route version, valid from the date the version was
-- first fetched until the next version appeared (exclusive).
with versions as (
    select * from {{ ref('stg_route_versions') }}
)

select
    route_code || '-' || content_hash || '-' || cast(fetched_date as varchar) as route_version_key,
    route_code,
    content_hash,
    operator_id,
    operator_name,
    operator_color,
    has_ida,
    has_regreso,
    stop_count,
    fetched_date as valid_from,
    lead(fetched_date) over (partition by route_code order by fetched_date) as valid_to,
    lead(fetched_date) over (partition by route_code order by fetched_date) is null as is_current
from versions
