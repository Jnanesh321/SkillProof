import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import pg from "pg";

const __dirname = dirname(fileURLToPath(import.meta.url));
const serverRoot = existsSync(resolve(__dirname, "..", "package.json"))
  ? resolve(__dirname, "..")
  : resolve(__dirname, "../..");

// Load server/.env if present, else repo root ../.env (no-op in cloud where env vars are injected)
const localEnv = resolve(serverRoot, ".env");
const rootEnv = resolve(serverRoot, "../.env");
if (existsSync(localEnv)) dotenv.config({ path: localEnv });
else if (existsSync(rootEnv)) dotenv.config({ path: rootEnv });

const dataCandidates = [
  resolve(serverRoot, "../data"),
  resolve(process.cwd(), "../data"),
  resolve(process.cwd(), "data"),
  resolve(serverRoot, "../../ps3_mock_kit"),
];
export const DATA_DIR = dataCandidates.find((p) => existsSync(p)) ?? dataCandidates[0];

const schemaCandidates = [
  resolve(serverRoot, "schema.sql"),
  resolve(process.cwd(), "schema.sql"),
  resolve(process.cwd(), "server/schema.sql"),
];
export const SCHEMA_PATH = schemaCandidates.find((p) => existsSync(p)) ?? schemaCandidates[0];

const connectionString =
  process.env.DATABASE_URL ??
  "postgres://skillproof:skillproof@localhost:5434/skillproof";

function needsSsl(urlStr: string): boolean {
  try {
    const host = new URL(urlStr).hostname.toLowerCase();
    return host !== "localhost" && host !== "127.0.0.1" && host !== "::1" && host !== "db";
  } catch {
    return false;
  }
}

export const pool = new pg.Pool({
  connectionString,
  ...(needsSsl(connectionString) ? { ssl: { rejectUnauthorized: false } } : {}),
});

pool.on("error", (err) => {
  console.error("[pg pool error]", err);
});
