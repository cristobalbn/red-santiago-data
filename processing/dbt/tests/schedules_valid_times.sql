-- Schedule times must be HH:MM (00-29h allowed: services past midnight).
select route_code, direction, day_type, start_time, end_time
from {{ source('silver', 'schedules') }}
where not regexp_like(coalesce(start_time, ''), '^([01][0-9]|2[0-9]):[0-5][0-9]$')
   or not regexp_like(coalesce(end_time, ''), '^([01][0-9]|2[0-9]):[0-5][0-9]$')
   or day_type = 'unknown'
