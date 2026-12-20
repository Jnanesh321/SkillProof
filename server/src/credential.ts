// Tamper-evident credentials: Ed25519 JWS (EdDSA) via `jose` + public JWKS + evidence digest.
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  KeyObject,
} from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CompactSign, compactVerify, exportJWK, JWK } from "jose";

const KEY_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..", ".keys");
export const KEY_ID = "skillproof-ed25519-1";

function loadKeys(): { priv: KeyObject; pub: KeyObject } {
  const privPath = `${KEY_DIR}/priv.pem`;
  const pubPath = `${KEY_DIR}/pub.pem`;
  if (!existsSync(privPath) || !existsSync(pubPath)) {
    mkdirSync(KEY_DIR, { recursive: true });
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    writeFileSync(privPath, privateKey.export({ type: "pkcs8", format: "pem" }));
    writeFileSync(pubPath, publicKey.export({ type: "spki", format: "pem" }));
  }
  return {
    priv: createPrivateKey(readFileSync(privPath)),
    pub: createPublicKey(readFileSync(pubPath)),
  };
}

const keys = loadKeys();
let cachedJwk: JWK | null = null;

/** Deterministic canonical JSON (sorted keys) for reproducible digests & signing. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.entries(v as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}

export function sha256Hex(v: unknown): string {
  const input = typeof v === "string" ? v : canonical(v);
  return createHash("sha256").update(input, "utf8").digest("hex");
}

export async function signJws(payload: Record<string, unknown>): Promise<string> {
  const bytes = new TextEncoder().encode(canonical(payload));
  return new CompactSign(bytes)
    .setProtectedHeader({ alg: "EdDSA", kid: KEY_ID, typ: "JWT" })
    .sign(keys.priv);
}

export async function verifyJws(
  jws: string
): Promise<{ valid: boolean; payload?: Record<string, unknown>; reason?: string }> {
  try {
    const { payload } = await compactVerify(jws, keys.pub);
    const decoded = JSON.parse(new TextDecoder().decode(payload)) as Record<string, unknown>;
    return { valid: true, payload: decoded };
  } catch (err) {
    return {
      valid: false,
      reason: err instanceof Error ? err.message : "signature_mismatch",
    };
  }
}

export async function publicJwks(): Promise<{ keys: JWK[] }> {
  if (!cachedJwk) {
    const jwk = await exportJWK(keys.pub);
    cachedJwk = { ...jwk, kid: KEY_ID, alg: "EdDSA", use: "sig" };
  }
  return { keys: [cachedJwk] };
}

export const publicKeyPem = () =>
  keys.pub.export({ type: "spki", format: "pem" }).toString();

// Legacy helpers retained for existing credential.test.ts compatibility
import { sign as rawSign, verify as rawVerify } from "node:crypto";
export const signPayload = (payload: unknown) =>
  rawSign(null, Buffer.from(canonical(payload)), keys.priv).toString("base64url");
export const verifyPayload = (payload: unknown, sig: string) =>
  rawVerify(null, Buffer.from(canonical(payload)), keys.pub, Buffer.from(sig, "base64url"));
