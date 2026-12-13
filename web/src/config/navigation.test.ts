import { describe, expect, it } from "vitest";

import { DEFAULT_ROLES, VIEW_PERMISSIONS } from "@/server/auth/permissions";

import { findNavItem, HOME_HREF, isActive, landingHref, navItems, navigation, visibleNavHrefs } from "./navigation";

describe("navigation", () => {
  it("has unique hrefs", () => {
    const hrefs = navItems.map((item) => item.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it("starts with transport analysis and retains the ingestion dashboard and tools", () => {
    expect(navigation.map(({ label, items }) => [label, items.map(({ href }) => href)])).toEqual([
      ["Transporte", [HOME_HREF, "/routes"]],
      ["Datos", ["/catalog", "/explorer", "/assistant"]],
      ["Operación", ["/overview", "/pipelines", "/quarantine", "/sources", "/monitoring", "/quality"]],
      ["Administración", ["/admin"]],
    ]);
  });

  it("keeps the prior access for default roles without adding action permissions", () => {
    const reads = [HOME_HREF, "/routes", "/catalog", "/overview", "/pipelines", "/sources", "/monitoring", "/quality"];
    expect(visibleNavHrefs(DEFAULT_ROLES[0].permissions)).toEqual(navItems.map(({ href }) => href));
    expect(visibleNavHrefs(DEFAULT_ROLES[1].permissions)).toEqual([...reads.slice(0, 3), "/explorer", "/assistant", ...reads.slice(3)]);
    expect(visibleNavHrefs(DEFAULT_ROLES[2].permissions)).toEqual(reads);
    expect(visibleNavHrefs([VIEW_PERMISSIONS.catalog])).toEqual(["/catalog"]);
    expect(visibleNavHrefs([])).toEqual([]);
  });

  it("opens a section on the first of its pages that is granted", () => {
    expect(visibleNavHrefs([VIEW_PERMISSIONS.networkTimes, VIEW_PERMISSIONS.networkStops])).toEqual(["/network/stops"]);
    const network = findNavItem(HOME_HREF);
    expect(landingHref(network, ["/network/stops"])).toBe("/network/stops");
    expect(landingHref(network, ["/routes"])).toBeUndefined();
  });

  it("marks the root only on an exact match", () => {
    expect(isActive("/", "/")).toBe(true);
    expect(isActive("/pipelines", "/")).toBe(false);
  });

  it("marks nested routes of a section as active", () => {
    expect(isActive("/pipelines/abc", "/pipelines")).toBe(true);
    expect(isActive("/pipelines-old", "/pipelines")).toBe(false);
  });

  it("fails loudly for unknown items", () => {
    expect(() => findNavItem("/nope")).toThrow();
    expect(findNavItem("/catalog").title).toBe("Catálogo");
  });
});
