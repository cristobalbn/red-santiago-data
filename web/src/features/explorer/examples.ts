export type ExampleQuery = { title: string; sql: string };

export const EXAMPLE_QUERIES: ExampleQuery[] = [
  {
    title: "Paraderos y recorridos por comuna",
    sql: `SELECT comuna, stop_count, route_count
FROM rsd_dev_gold.agg_stops_by_comuna
ORDER BY stop_count DESC`,
  },
  {
    title: "Recorridos por empresa operadora",
    sql: `SELECT operator_name, count(*) AS routes, sum(stop_count) AS stops
FROM rsd_dev_gold.dim_route
WHERE is_current
GROUP BY operator_name
ORDER BY routes DESC`,
  },
  {
    title: "Historial de un recorrido",
    sql: `SELECT route_code, operator_name, stop_count, valid_from, valid_to, is_current
FROM rsd_dev_gold.dim_route
WHERE route_code = '101'
ORDER BY valid_from`,
  },
  {
    title: "Cambios recientes en la red",
    sql: `SELECT change_date, route_code, change_type,
       stops_changed, shape_changed, schedule_changed
FROM rsd_dev_gold.fct_network_changes
ORDER BY change_date DESC, route_code
LIMIT 50`,
  },
  {
    title: "Recorridos con más paraderos",
    sql: `SELECT route_code, operator_name, stop_count
FROM rsd_dev_gold.dim_route
WHERE is_current
ORDER BY stop_count DESC
LIMIT 20`,
  },
];
