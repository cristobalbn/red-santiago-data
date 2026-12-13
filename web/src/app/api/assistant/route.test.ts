import { beforeEach, describe, expect, it, vi } from "vitest";

import { askAssistant } from "@/features/assistant/server/ask";
import { getCurrentUser } from "@/server/auth/session";

import { POST } from "./route";

vi.mock("@/features/assistant/server/ask", () => ({ askAssistant: vi.fn() }));
vi.mock("@/server/auth/session", () => ({ getCurrentUser: vi.fn() }));

const post = (headers: Record<string, string>) =>
  POST(new Request("http://localhost/api/assistant", { method: "POST", headers, body: JSON.stringify({ question: "hola" }) }));
const valid = { origin: "http://localhost", "content-type": "application/json" };

describe("POST /api/assistant", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("APP_URL", "http://localhost");
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "u", permissions: ["assistant:use"] } as never);
    vi.mocked(askAssistant).mockResolvedValue({ status: "idle" });
  });

  it("answers its own pages", async () => {
    expect((await post(valid)).status).toBe(200);
    expect(askAssistant).toHaveBeenCalledWith(expect.objectContaining({ id: "u" }), { question: "hola" });
  });

  it.each([
    ["another origin", { ...valid, origin: "https://otro.example" }],
    ["no origin", { "content-type": "application/json" }],
    ["a form post", { ...valid, "content-type": "text/plain" }],
  ])("refuses %s before spending anything", async (_name, headers) => {
    expect((await post(headers as Record<string, string>)).status).toBe(403);
    expect(askAssistant).not.toHaveBeenCalled();
  });

  it("needs a session and the permission", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "u", permissions: [] } as never);
    expect((await post(valid)).status).toBe(404);
    vi.mocked(getCurrentUser).mockResolvedValue(null);
    expect((await post(valid)).status).toBe(401);
    expect(askAssistant).not.toHaveBeenCalled();
  });
});
