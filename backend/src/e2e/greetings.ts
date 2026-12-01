// The greetings feed's datasets.
import { createGreeting } from "../routes/greetings.js";
import type { Dataset } from "./datasets.js";

export const greetingDatasets: Record<string, Dataset> = {
  greetings: {
    description: "Three greetings in the shared feed, posted by this user.",
    async load(ctx, userId) {
      for (const message of ["Good morning", "Hello from the dataset", "Welcome back"]) {
        await createGreeting(ctx, userId, message);
      }
    },
  },
};
