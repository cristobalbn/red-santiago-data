-- Warn when red.cl's registry coordinates (stopCoordenadaX/Y) disagree with pos.
{{ config(severity='warn') }}
select stop_code, valid_from, lat, lon
from {{ ref('dim_stop') }}
where not coords_consistent
