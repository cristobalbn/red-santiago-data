import "server-only";

/**
 * Names of the AWS resources the app monitors. They follow the Terraform
 * naming convention `rsd-<environment>-*` (infrastructure/terraform).
 */
const ENVIRONMENT = "dev";
const PREFIX = `rsd-${ENVIRONMENT}`;

export const platformResources = {
  routesQueue: `${PREFIX}-redcl-routes.fifo`,
  routesDlq: `${PREFIX}-redcl-routes-dlq.fifo`,
  glueJob: `${PREFIX}-bronze-to-silver`,
  alarmNamePrefix: `${PREFIX}-`,
} as const;
