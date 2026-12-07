// Not 127.0.0.1: Next rewrites it to "localhost" in the proxy and then takes its own rewrites for external ones.
export const appUrl = "http://localhost:3910";
export const awsUrl = "http://127.0.0.1:3911";

const postgresPort = Number(process.env.RSD_E2E_POSTGRES_PORT ?? "55432");
if (!Number.isInteger(postgresPort) || postgresPort < 1 || postgresPort > 65535) {
  throw new Error("RSD_E2E_POSTGRES_PORT must be a valid TCP port");
}

export const testEnv = {
  APP_URL: appUrl,
  DATABASE_URL: `postgresql://rsd_e2e:rsd_e2e@127.0.0.1:${postgresPort}/rsd_e2e`,
  DATABASE_SSL_CA: "",
  AUTH_ISSUER: awsUrl,
  AUTH_DOMAIN: awsUrl,
  AUTH_CLIENT_ID: "browser-tests",
  AUTH_CLIENT_SECRET: "fixture",
  AUTH_SESSION_SECRET: "local-browser-tests-only-not-a-secret",
  DATA_LAKE_BUCKET: "browser-fixtures",
  AWS_REGION: "us-east-2",
  AWS_ENDPOINT_URL: awsUrl,
  AWS_ENDPOINT_URL_S3: awsUrl,
  AWS_ENDPOINT_URL_GLUE: awsUrl,
  AWS_ENDPOINT_URL_SQS: awsUrl,
  AWS_ENDPOINT_URL_ATHENA: awsUrl,
  AWS_ACCESS_KEY_ID: "fixture",
  AWS_SECRET_ACCESS_KEY: "fixture",
  AWS_SESSION_TOKEN: "",
  AWS_PROFILE: "",
  AWS_EC2_METADATA_DISABLED: "true",
  ORIGIN_VERIFY_SECRET: "",
  SSM_PREFIX: "",
};
