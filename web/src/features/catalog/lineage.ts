/**
 * Where each catalog table comes from. This is declared from the code that builds
 * the tables (processing/), not read from AWS; lineage.test.ts keeps the dbt part
 * in step with the models. Keys are `<layer>.<table>`.
 */

type Lineage = { producer: string; sources: string[]; feedsNetwork: boolean };

const BRONZE = "bronze/redcl/recorrido";
const GLUE = "Job de Glue bronze → silver";
const DBT = "Modelo dbt sobre Athena";
const STAGING = "staging.stg_route_versions";

const silver = (feedsNetwork: boolean): Lineage => ({ producer: GLUE, sources: [BRONZE], feedsNetwork });
const gold = (sources: string[], feedsNetwork: boolean): Lineage => ({ producer: DBT, sources, feedsNetwork });

export const LINEAGE: Record<string, Lineage> = {
  "silver.routes": silver(false),
  "silver.route_directions": silver(true),
  "silver.route_stops": silver(true),
  "silver.route_shapes": silver(true),
  "silver.schedules": silver(true),
  [STAGING]: {
    producer: "Vista dbt intermedia (no se muestra en el catálogo)",
    sources: ["silver.routes", "silver.route_stops", "silver.route_shapes", "silver.schedules"],
    feedsNetwork: false,
  },
  "gold.dim_route": gold([STAGING], true),
  "gold.dim_stop": gold(["silver.route_stops"], true),
  "gold.fct_network_changes": gold([STAGING], true),
  "gold.agg_stops_by_comuna": gold(["gold.dim_route", "silver.route_stops"], false),
};

/** Tables built directly from `key`. */
export function consumersOf(key: string): string[] {
  return Object.entries(LINEAGE).flatMap(([name, { sources }]) => (sources.includes(key) ? [name] : []));
}
