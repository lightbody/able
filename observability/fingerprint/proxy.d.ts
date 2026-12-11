// Types for proxy.js. Keep them in step with it.
import type { SourcemapIndex } from "./index.js";

export interface ProcessOptions {
  /** The frontend's own origin: only its chunks are mapped. */
  origin: string;
  /** A chunk's index by its path (/assets/main-abc.js), or null if there's none. */
  loadIndex(path: string): Promise<SourcemapIndex | null>;
}

/** Rewrites a Faro payload's exceptions in place, and returns it. */
export function processPayload<T>(payload: T, options: ProcessOptions): Promise<T>;
