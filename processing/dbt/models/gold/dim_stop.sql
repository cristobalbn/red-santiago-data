-- SCD type 2 for stops. A stop appears in many routes; its attributes are
-- taken per snapshot date, and consecutive identical snapshots are collapsed
-- into a single version.
with snapshots as (
    select
        stop_code,
        fetched_date,
        max(stop_name) as stop_name,
        max(comuna) as comuna,
        max(street_axis) as street_axis,
        round(avg(lat), 6) as lat,
        round(avg(lon), 6) as lon,
        bool_and(coalesce(coords_consistent, false)) as coords_consistent
    from {{ source('silver', 'route_stops') }}
    where stop_code is not null
    group by 1, 2
),

fingerprinted as (
    select
        *,
        to_hex(md5(to_utf8(concat_ws('|', stop_name, comuna, street_axis,
            cast(lat as varchar), cast(lon as varchar))))) as attributes_hash
    from snapshots
),

flagged as (
    select
        *,
        coalesce(
            attributes_hash != lag(attributes_hash) over (partition by stop_code order by fetched_date),
            true
        ) as starts_version
    from fingerprinted
),

versions as (
    select * from flagged where starts_version
)

select
    stop_code || '-' || attributes_hash || '-' || cast(fetched_date as varchar) as stop_version_key,
    stop_code,
    stop_name,
    comuna,
    street_axis,
    lat,
    lon,
    coords_consistent,
    fetched_date as valid_from,
    lead(fetched_date) over (partition by stop_code order by fetched_date) as valid_to,
    lead(fetched_date) over (partition by stop_code order by fetched_date) is null as is_current
from versions
