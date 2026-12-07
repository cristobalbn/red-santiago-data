import { beforeEach, describe, expect, it, vi } from "vitest";

import { setCognitoUserEnabled } from "./cognito";

const { send } = vi.hoisted(() => ({ send: vi.fn() }));

vi.mock("@/server/env", () => ({
  env: () => ({ AWS_REGION: "us-east-2", AUTH_ISSUER: "https://example.test/pool" }),
}));
vi.mock("@aws-sdk/client-cognito-identity-provider", () => {
  const command = (name: string) => class { name = name; };
  return {
    CognitoIdentityProviderClient: class { send = send; },
    AdminCreateUserCommand: command("create"),
    AdminDisableUserCommand: command("disable"),
    AdminEnableUserCommand: command("enable"),
    AdminUserGlobalSignOutCommand: command("signOut"),
  };
});

const sent = () => send.mock.calls.map(([command]) => command.name);

describe("setCognitoUserEnabled", () => {
  beforeEach(() => send.mockReset());

  it("still revokes the tokens when disabling fails, and reports the failure", async () => {
    send.mockRejectedValueOnce(new Error("disable failed"));

    await expect(setCognitoUserEnabled("member@example.test", false)).rejects.toThrow("disable failed");
    expect(sent()).toEqual(["disable", "signOut"]);
  });

  it("reports a failed sign out after disabling", async () => {
    send.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("sign out failed"));

    await expect(setCognitoUserEnabled("member@example.test", false)).rejects.toThrow("sign out failed");
  });
});
