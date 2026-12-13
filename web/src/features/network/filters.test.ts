import { describe, expect, it } from "vitest";

import {
  buildExportUrl,
  buildNetworkSearchParams,
  filterStopsByNetwork,
  hasActiveFilters,
  matchesRouteFilters,
  matchesStopSearch,
  parseNetworkFilters,
  parseStopSearch,
  UNASSIGNED_OPERATOR,
  withNetworkFilters,
} from "./filters";

describe("network URL filters", () => {
  it("parses operator and comuna from Record or URLSearchParams and drops blank values", () => {
    expect(parseNetworkFilters({ operator: " Redbus Urbano ", comuna: "" })).toEqual({
      operator: "Redbus Urbano",
      comuna: null,
    });
    expect(parseNetworkFilters({ operator: ["Buses Vule", "Other"], comuna: "Maipú" })).toEqual({
      operator: "Buses Vule",
      comuna: "Maipú",
    });
    expect(parseNetworkFilters(new URLSearchParams("operator=Metbus&comuna=Santiago"))).toEqual({
      operator: "Metbus",
      comuna: "Santiago",
    });
    expect(hasActiveFilters(parseNetworkFilters(undefined))).toBe(false);
  });

  it("serializes filters onto tab hrefs and preserves extra params when requested", () => {
    expect(withNetworkFilters("/network/stops", { operator: null, comuna: null })).toBe("/network/stops");
    expect(withNetworkFilters("/network/stops", { operator: "Redbus Urbano", comuna: "Maipú" })).toBe(
      "/network/stops?operator=Redbus+Urbano&comuna=Maip%C3%BA",
    );
    const updated = buildNetworkSearchParams(
      { operator: null, comuna: "Recoleta" },
      new URLSearchParams("operator=Redbus&mode=comunas"),
    );
    expect(updated.get("operator")).toBeNull();
    expect(updated.get("comuna")).toBe("Recoleta");
    expect(updated.get("mode")).toBe("comunas");
  });

  it("filters routes and stops consistently by operator and comuna", () => {
    const routes = [
      { code: "101", operator: "Redbus Urbano", comunas: ["Maipú", "Recoleta"] },
      { code: "201", operator: null, comunas: ["Santiago"] },
    ];
    expect(routes.filter((r) => matchesRouteFilters(r, { operator: UNASSIGNED_OPERATOR, comuna: null }))).toHaveLength(1);
    expect(routes.filter((r) => matchesRouteFilters(r, { operator: "Redbus Urbano", comuna: "Recoleta" }))).toHaveLength(1);
    expect(routes.filter((r) => matchesRouteFilters(r, { operator: "Redbus Urbano", comuna: "Santiago" }))).toHaveLength(0);

    const stops = [
      { code: "PA10", comuna: "Maipú", routes: ["101", "201"] },
      { code: "PB20", comuna: "Recoleta", routes: ["101"] },
      { code: "PX1", comuna: "Santiago", routes: ["201"] },
    ];
    const allowed = new Set(["101"]);
    const filtered = filterStopsByNetwork(stops, allowed, { operator: "Redbus Urbano", comuna: null });
    expect(filtered).toEqual([
      { code: "PA10", comuna: "Maipú", routes: ["101"] },
      { code: "PB20", comuna: "Recoleta", routes: ["101"] },
    ]);
    expect(filterStopsByNetwork(stops, allowed, { operator: "Redbus Urbano", comuna: "Recoleta" })).toEqual([
      { code: "PB20", comuna: "Recoleta", routes: ["101"] },
    ]);
  });

  it("builds server CSV export URLs with dataset and active filters", () => {
    expect(
      buildExportUrl("compare", { operator: "Redbus Urbano", comuna: null }, { mode: "comunas", a: "Maipú", b: "Recoleta" }),
    ).toBe("/api/network/export?operator=Redbus+Urbano&dataset=compare&mode=comunas&a=Maip%C3%BA&b=Recoleta");
  });
});

describe("stop search", () => {
  const stop = { code: "PA10", name: "Plaza de Maipú" };

  it("matches name or code, ignoring case and accents", () => {
    for (const search of ["maipu", "  MAIPÚ ", "pa10", ""]) expect(matchesStopSearch(stop, search)).toBe(true);
    expect(matchesStopSearch(stop, "recoleta")).toBe(false);
    expect(matchesStopSearch({ code: "PB20", name: null }, "pb2")).toBe(true);
  });

  it("reads a trimmed search from the URL, no longer than the export accepts", () => {
    expect(parseStopSearch({ q: "  plaza " })).toBe("plaza");
    expect(parseStopSearch({})).toBe("");
    expect(parseStopSearch({ q: "a".repeat(200) })).toHaveLength(120);
  });
});
