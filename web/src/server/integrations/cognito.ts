import "server-only";

import {
  AdminCreateUserCommand,
  AdminDisableUserCommand,
  AdminEnableUserCommand,
  AdminUserGlobalSignOutCommand,
  CognitoIdentityProviderClient,
} from "@aws-sdk/client-cognito-identity-provider";

import { env } from "@/server/env";

let client: CognitoIdentityProviderClient | undefined;

function cognito(): CognitoIdentityProviderClient {
  client ??= new CognitoIdentityProviderClient({ region: env().AWS_REGION });
  return client;
}

/** The user pool id is the last path segment of the issuer URL. */
function userPoolId(): string {
  return new URL(env().AUTH_ISSUER).pathname.replace(/^\//, "");
}

/** Creates the user in Cognito; Cognito emails them a temporary password. Returns the `sub`. */
export async function inviteCognitoUser(email: string): Promise<string> {
  const response = await cognito().send(
    new AdminCreateUserCommand({
      UserPoolId: userPoolId(),
      Username: email,
      DesiredDeliveryMediums: ["EMAIL"],
      UserAttributes: [
        { Name: "email", Value: email },
        { Name: "email_verified", Value: "true" },
      ],
    }),
  );
  const sub = response.User?.Attributes?.find((attribute) => attribute.Name === "sub")?.Value;
  if (!sub) throw new Error("Cognito did not return the new user's sub");
  return sub;
}

/** Disabling also revokes refresh tokens so existing sessions cannot be renewed. */
export async function setCognitoUserEnabled(email: string, enabled: boolean): Promise<void> {
  const input = { UserPoolId: userPoolId(), Username: email };
  if (enabled) {
    await cognito().send(new AdminEnableUserCommand(input));
  } else {
    try {
      await cognito().send(new AdminDisableUserCommand(input));
    } finally {
      // Revoke tokens even if disabling failed; either failure still reaches the caller.
      await cognito().send(new AdminUserGlobalSignOutCommand(input));
    }
  }
}
