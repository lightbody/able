// Types for index.js. Keep them in step with it.

export type FingerprintLayer = "given" | "stack" | "files" | "type" | "unmapped";

export interface Fingerprint {
  /** 16 hex characters, or the error's own `fingerprint` (layer "given"). */
  fingerprint: string;
  layer: FingerprintLayer;
}

export interface Frame {
  /** The file: a path, URL or repo-relative source file. */
  file?: string;
  /** The function's name, as the stack or the source map index gives it. */
  fn?: string;
  /** The original line, for showing the stack. Never part of a fingerprint. */
  line?: number;
  /** Set when the caller knows the frame isn't the app's own code. */
  library?: boolean;
}

export interface FingerprintInput {
  type?: string;
  message?: string;
  /** Top first. */
  frames?: Frame[];
  given?: unknown;
  unmapped?: boolean;
}

export function fingerprint(input: FingerprintInput): Fingerprint;
export function errorFingerprint(err: unknown): Fingerprint;
export function canonicalMessage(message: unknown): string;
export function parseV8Stack(stack: string | undefined): Frame[];
export function isLibraryFrame(frame: Frame): boolean;
export function normalizeFile(file: string | undefined): string;
export function normalizeFn(fn: string | undefined): string;

/** A chunk's source map index, as observability/fingerprint/build-index.mjs writes it. */
export interface SourcemapIndex {
  v: number;
  files: string[];
  names: string[];
  /** [bundle line, bundle column (0-based), file, name, original line] */
  rows: Array<[number, number, number, number, number]>;
}

export function lookupFrame(index: SourcemapIndex, line: number, column: number): Frame | null;
