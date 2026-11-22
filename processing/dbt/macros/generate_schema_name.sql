{#- Use the configured schema as-is (rsd_dev_silver_stg / rsd_dev_gold)
    instead of dbt's default "<target>_<custom>" concatenation. -#}
{% macro generate_schema_name(custom_schema_name, node) -%}
    {%- if custom_schema_name is none -%}
        {{ target.schema }}
    {%- else -%}
        rsd_dev_{{ custom_schema_name | trim }}
    {%- endif -%}
{%- endmacro %}
