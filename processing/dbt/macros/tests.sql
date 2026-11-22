{#- Generic data tests. Each returns the offending rows (0 rows = pass). -#}

{% test in_range(model, column_name, min, max) %}
select {{ column_name }} from {{ model }}
where {{ column_name }} < {{ min }} or {{ column_name }} > {{ max }}
{% endtest %}

{% test one_current_row_per_key(model, key) %}
select {{ key }}, count(*) as current_rows
from {{ model }}
group by {{ key }}
having sum(case when is_current then 1 else 0 end) != 1
{% endtest %}

{% test valid_interval(model) %}
select * from {{ model }}
where valid_to is not null and valid_to <= valid_from
{% endtest %}

{% test unique_combination(model, columns) %}
select {{ columns | join(', ') }}, count(*) as n
from {{ model }}
group by {{ columns | join(', ') }}
having count(*) > 1
{% endtest %}
