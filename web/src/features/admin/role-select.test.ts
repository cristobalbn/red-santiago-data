import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { UserRowActions } from "./components/user-row-actions";

vi.mock("./actions", () => ({ changeRoleAction: vi.fn(), setActiveAction: vi.fn() }));

const render = (role: string | null) =>
  renderToStaticMarkup(createElement(UserRowActions, {
    userId: "1", email: "a@example.com", areas: [], role, isActive: true, cognitoUnknown: false, isSelf: false,
  }));

describe("user role select", () => {
  // Showing a default role hid that none was assigned, and picking it fired no change.
  it("does not preselect a role for a user without one", () => {
    const html = render(null);
    expect(html).toMatch(/<option value="" disabled="" selected="">Sin rol<\/option>/);
    expect(html).not.toMatch(/value="viewer"[^>]*selected/);
  });

  it("selects the assigned role and drops the placeholder", () => {
    const html = render("analyst");
    expect(html).toMatch(/value="analyst"[^>]*selected/);
    expect(html).not.toContain("Sin rol");
  });
});
