import "server-only";

import {
  GetJobRunsCommand,
  GetTableCommand,
  GetTablesCommand,
  GlueClient,
  type JobRun,
  type Table,
} from "@aws-sdk/client-glue";

import { env } from "@/server/env";

let client: GlueClient | undefined;

function glue(): GlueClient {
  client ??= new GlueClient({ region: env().AWS_REGION });
  return client;
}

export async function getTables(database: string): Promise<Table[]> {
  const tables: Table[] = [];
  let token: string | undefined;
  do {
    const page = await glue().send(new GetTablesCommand({ DatabaseName: database, NextToken: token }));
    tables.push(...(page.TableList ?? []));
    token = page.NextToken;
  } while (token);
  return tables;
}

export async function getJobRuns(jobName: string, maxResults = 10): Promise<JobRun[]> {
  const response = await glue().send(new GetJobRunsCommand({ JobName: jobName, MaxResults: maxResults }));
  return response.JobRuns ?? [];
}

export async function getTable(database: string, name: string): Promise<Table | null> {
  try {
    const response = await glue().send(new GetTableCommand({ DatabaseName: database, Name: name }));
    return response.Table ?? null;
  } catch (error) {
    if ((error as { name?: string }).name === "EntityNotFoundException") return null;
    throw error;
  }
}
