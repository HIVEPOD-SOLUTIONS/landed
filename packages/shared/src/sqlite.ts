// node:sqlite loaded through createRequire so bundlers and test runners (Vite 5
// does not know `node:sqlite` is a built-in) never try to resolve it.
import { createRequire } from "node:module";
import type { DatabaseSync as DatabaseSyncType } from "node:sqlite";

const nodeRequire = createRequire(import.meta.url);
export const DatabaseSync = (nodeRequire("node:sqlite") as typeof import("node:sqlite")).DatabaseSync;
export type DatabaseSync = DatabaseSyncType;
