import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { LINEAGE } from "./lineage";

const models = fileURLToPath(new URL("../../../../processing/dbt/models/", import.meta.url));

describe("lineage", () => {
  it.each(["staging", "gold"])("matches the refs and sources of the %s dbt models", (folder) => {
    const files = readdirSync(`${models}${folder}`).filter((file) => file.endsWith(".sql"));
    const declared = Object.keys(LINEAGE).filter((key) => key.startsWith(`${folder}.`));
    expect(files.map((file) => `${folder}.${file.replace(".sql", "")}`).sort()).toEqual(declared.sort());

    for (const file of files) {
      const sql = readFileSync(`${models}${folder}/${file}`, "utf-8");
      const refs = [...sql.matchAll(/ref\('(\w+)'\)/g)].map(([, name]) =>
        `${name.startsWith("stg_") ? "staging" : "gold"}.${name}`);
      const sources = [...sql.matchAll(/source\('silver',\s*'(\w+)'\)/g)].map(([, name]) => `silver.${name}`);
      expect([...new Set([...refs, ...sources])].sort(), file)
        .toEqual([...LINEAGE[`${folder}.${file.replace(".sql", "")}`].sources].sort());
    }
  });
});
