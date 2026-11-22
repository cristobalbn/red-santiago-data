import { GetParametersByPathCommand, SSMClient } from "@aws-sdk/client-ssm";

/**
 * Copies every parameter under `prefix` into process.env (name = last path
 * segment). Secrets never appear in the Lambda configuration, only here at
 * runtime. Variables already set in the environment win.
 */
export async function loadSsmParameters(prefix: string): Promise<void> {
  const client = new SSMClient({ region: process.env.AWS_REGION });
  let token: string | undefined;
  let loaded = 0;
  do {
    const page = await client.send(
      new GetParametersByPathCommand({ Path: prefix, WithDecryption: true, Recursive: false, NextToken: token }),
    );
    for (const parameter of page.Parameters ?? []) {
      const name = parameter.Name?.split("/").pop();
      if (name && parameter.Value !== undefined && process.env[name] === undefined) {
        process.env[name] = parameter.Value;
        loaded++;
      }
    }
    token = page.NextToken;
  } while (token);
  console.info(`Loaded ${loaded} configuration values from ${prefix}`);
}
