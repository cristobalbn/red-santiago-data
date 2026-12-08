-- One row per stored route version, with fingerprints of each component so
-- downstream models can tell WHAT changed between versions.
with routes as (
    select * from {{ source('silver', 'routes') }}
),

stops as (
    select
        route_code, content_hash, fetched_date,
        to_hex(md5(to_utf8(array_join(array_agg(
            direction || ':' || cast(stop_sequence as varchar) || ':' || coalesce(stop_code, '')
            order by direction, stop_sequence), '|')))) as stops_fingerprint,
        count(*) as stop_count
    from {{ source('silver', 'route_stops') }}
    group by 1, 2, 3
),

shapes as (
    select
        route_code, content_hash, fetched_date,
        to_hex(md5(to_utf8(array_join(array_agg(
            direction || ':' || cast(lat as varchar) || ',' || cast(lon as varchar)
            order by direction, point_sequence), '|')))) as shape_fingerprint
    from {{ source('silver', 'route_shapes') }}
    group by 1, 2, 3
),

schedules as (
    select
        route_code, content_hash, fetched_date,
        to_hex(md5(to_utf8(array_join(array_agg(
            direction || ':' || day_type || ':' || coalesce(start_time, '') || '-' || coalesce(end_time, '')
            order by direction, day_type), '|')))) as schedule_fingerprint
    from {{ source('silver', 'schedules') }}
    group by 1, 2, 3
)

select
    r.route_code,
    r.content_hash,
    r.fetched_date,
    r.operator_id,
    r.operator_name,
    r.operator_color,
    r.has_ida,
    r.has_regreso,
    st.stop_count,
    st.stops_fingerprint,
    sh.shape_fingerprint,
    sc.schedule_fingerprint
from routes r
left join stops st
    on st.route_code = r.route_code and st.content_hash = r.content_hash and st.fetched_date = r.fetched_date
left join shapes sh
    on sh.route_code = r.route_code and sh.content_hash = r.content_hash and sh.fetched_date = r.fetched_date
left join schedules sc
    on sc.route_code = r.route_code and sc.content_hash = r.content_hash and sc.fetched_date = r.fetched_date
