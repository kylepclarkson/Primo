import { customAlphabet } from "nanoid";

/**
 * Ids end up in exported class and keyframe names (`primo-<projectId>-<nodeId>`),
 * so they use only lowercase letters and digits. They always follow a prefix,
 * so starting with a digit is fine.
 */
const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";

export const NODE_ID_LENGTH = 8;
export const PROJECT_ID_LENGTH = 6;

const nodeId = customAlphabet(ALPHABET, NODE_ID_LENGTH);
const projectId = customAlphabet(ALPHABET, PROJECT_ID_LENGTH);

export type IdGenerator = () => string;

export const newNodeId: IdGenerator = () => nodeId();
export const newProjectId: IdGenerator = () => projectId();

const CSS_SAFE_ID = /^[a-z0-9]{1,32}$/;

/** True if `id` is safe to embed in a CSS class or keyframe name. Imported ids are checked with this. */
export const isCssSafeId = (id: unknown): id is string =>
  typeof id === "string" && CSS_SAFE_ID.test(id);

/** Deterministic id generator for tests: `prefix0`, `prefix1`, … */
export function sequentialIds(prefix = "n"): IdGenerator {
  let i = 0;
  return () => `${prefix}${i++}`;
}
