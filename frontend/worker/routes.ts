// The paths the Worker answers with code of its own. Everything else is a
// built file, or index.html for the app's own pages, which Cloudflare serves
// without running any code.
//
// Each feature adds one line to `routes`. config.ts reads the same list, so
// the deployed Worker runs for these paths and no others.

import { api } from "./api.ts"; // able:only backend
import { telemetry } from "./telemetry.ts"; // able:only observability

/** What deploy.env (and CI) give a deploy, when config.ts writes its settings. */
export type DeployEnv = Record<string, string | undefined>;

/** A deploy's plain settings and R2 buckets. Secrets are sent apart (frontend.yml). */
export interface Settings {
  vars?: Record<string, string>;
  r2_buckets?: Array<{ binding: string; bucket_name: string }>;
  /** Rate limiters by binding, each with its requests a minute (rate-limit.ts). */
  limits?: Record<string, number>;
}

export interface Route {
  /** Starts and ends with "/". */
  prefix: string;
  /** What it needs at runtime: for a pull request's Preview when `pr` is given, else for Production. */
  settings(env: DeployEnv, pr?: string): Settings;
  handle(request: Request, env: object): Promise<Response>;
}

export const routes: Route[] = [
  api, // able:only backend
  telemetry, // able:only observability
];
