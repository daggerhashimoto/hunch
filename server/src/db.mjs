import { DatabaseSync } from "node:sqlite";
import { createStore } from "./store.mjs";
import fs from "node:fs";
import path from "node:path";

const DATA_DIR = path.resolve(import.meta.dirname, "../data");
fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, "safebet.sqlite"));

export const store = createStore(db);
// Preserve the local seeding scripts' named imports.
export const {
  upsertPlayer, getPlayer, getPlayerByCredential, listPlayers, recordTx, listRecentTxs,
  recordOddsSnapshot, getOddsHistory, hasFaucetClaim, recordFaucetClaim,
} = store;
