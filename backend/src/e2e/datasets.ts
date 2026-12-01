// Datasets: named starting states that a browser test can load for its
// own Test User before it starts, instead of clicking through onboarding.
// Each is code, run in the backend with the signed-in Test User's id: use
// the app's own domain functions where they exist, so seeded data follows
// the same rules as real data. POST /e2e/init/:name loads one
// (routes/e2e.ts), and only on a Preview.
//
// Each feature that has datasets adds one line to DATASETS.
import type { AppContext } from "../context.js";
import { greetingDatasets } from "./greetings.js"; // able:only postgres

export interface Dataset {
  /** One line: what the user has once it's loaded. Agents choose by it. */
  description: string;
  load(ctx: AppContext, userId: string): Promise<void>;
}

export const DATASETS: Record<string, Dataset> = {
  ...greetingDatasets, // able:only postgres
};
