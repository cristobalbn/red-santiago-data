/** Data sources the platform ingests (configuration, not data). */
export type DataSource = {
  key: string;
  name: string;
  description: string;
  baseUrl: string;
  isEnabled: boolean;
  rateLimitSeconds: number;
  endpoints: string[];
  schedule: string;
  /** What reads the source. */
  connector: string;
  /** Null while nobody has been assigned. */
  owner: string | null;
  /** `pipeline` ids in serving/runs.json that ingest this source. */
  pipelines: string[];
};

export const DATA_SOURCES: DataSource[] = [
  {
    key: "redcl",
    name: "Red Movilidad (red.cl)",
    description: "API REST pública, sin autenticación. Consumo respetuoso y sin paralelismo.",
    baseUrl: "https://www.red.cl/restservice_v2/rest",
    isEnabled: true,
    rateLimitSeconds: 3,
    endpoints: ["getservicios/all", "conocerecorrido"],
    schedule: "Todos los días a las 04:00 (hora de Santiago)",
    connector: "Barrido en Lambda con cola SQS FIFO",
    owner: null,
    pipelines: ["redcl_daily_sweep"],
  },
];
