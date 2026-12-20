// Strictly identity-blind role-based auth (Zero PII).
// Uses crypto.scryptSync + random salt for 4-digit PINs and Ed25519 JWS (`jose`) for session tokens.
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { signJws, verifyJws } from "../credential.js";
import { pool } from "../db.js";
import { patchRouterAsync } from "../safeRouter.js";

const router = patchRouterAsync(Router());

export type SessionRole = "learner" | "recruiter" | "judge";

export interface BlindSessionUser {
  role: SessionRole;
  learnerId: string | null;
  handle: string;
  dataOrigin: "synthetic_seed" | "live_session" | "demo";
  preferences: {
    preferredLanguage: "en" | "kn" | "hi";
    weeklyHours: number;
    targetRole: string;
    lowDataOnly: boolean;
  };
}

let authTableReady = false;
async function ensureAuthTable() {
  if (authTableReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS blind_auth (
      auth_id     TEXT PRIMARY KEY,
      role        TEXT NOT NULL CHECK (role IN ('learner','recruiter','judge')),
      learner_id  TEXT REFERENCES learners(learner_id) ON DELETE CASCADE,
      handle      TEXT NOT NULL UNIQUE,
      pin_hash    TEXT NOT NULL,
      pin_salt    TEXT NOT NULL,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  authTableReady = true;
}

function hashPin(pin: string, salt?: string): { hash: string; salt: string } {
  const s = salt ?? randomBytes(16).toString("hex");
  const derived = scryptSync(pin, s, 32).toString("hex");
  return { hash: derived, salt: s };
}

function verifyPin(pin: string, storedHash: string, salt: string): boolean {
  const derived = scryptSync(pin, salt, 32);
  const expected = Buffer.from(storedHash, "hex");
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

function normalizeLangCode(raw?: string | null): "en" | "kn" | "hi" {
  const v = String(raw ?? "en").trim().toLowerCase();
  if (v === "kn" || v === "kannada") return "kn";
  if (v === "hi" || v === "hindi") return "hi";
  return "en";
}

function isLowData(connectivity?: string | null): boolean {
  return ["low", "patchy", "2g", "3g", "slow"].some((k) =>
    String(connectivity ?? "").toLowerCase().includes(k)
  );
}

async function buildSessionToken(user: BlindSessionUser): Promise<string> {
  return signJws({
    typ: "skillproof_session",
    role: user.role,
    learnerId: user.learnerId,
    handle: user.handle,
    exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24, // 24h
  });
}

async function loadLearnerSession(learnerIdOrHandle: string): Promise<{
  learner_id: string;
  handle: string;
  preferred_language: string;
  connectivity: string | null;
  weekly_hours: number;
  target_role: string | null;
  data_origin: "synthetic_seed" | "live_session";
} | null> {
  const key = learnerIdOrHandle.trim();
  const { rows } = await pool.query(
    `SELECT learner_id, handle, preferred_language, connectivity, weekly_hours, target_role, data_origin
     FROM learners
     WHERE UPPER(learner_id) = UPPER($1) OR UPPER(handle) = UPPER($1)
     LIMIT 1`,
    [key]
  );
  return rows[0] ?? null;
}

const RegisterSchema = z.object({
  pin: z.string().regex(/^\d{4}$/, "PIN must be exactly 4 digits"),
  preferredLanguage: z.enum(["en", "kn", "hi"]).optional(),
  preferred_language: z.string().optional(),
  weeklyHours: z.number().int().min(1).max(40).optional(),
  weekly_hours_available: z.number().int().min(1).max(40).optional(),
  targetRole: z.string().optional(),
  target_role_id: z.string().optional(),
  lowDataOnly: z.boolean().optional(),
});

router.post("/auth/register", async (req, res) => {
  await ensureAuthTable();
  const parsed = RegisterSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: "invalid_registration", details: parsed.error.flatten() });
  }
  const d = parsed.data;
  const langCode = normalizeLangCode(d.preferredLanguage ?? d.preferred_language);
  const weeklyHours = d.weeklyHours ?? d.weekly_hours_available ?? 6;
  const targetRole = (d.targetRole ?? d.target_role_id ?? "J01").trim();
  const connectivity = d.lowDataOnly ? "low" : "normal";

  // Verify role exists
  const roleRes = await pool.query("SELECT role_id FROM roles WHERE role_id = $1", [targetRole]);
  if (!roleRes.rows[0]) {
    return res.status(400).json({ error: "invalid_role" });
  }

  // Generate unique blind ID & handle (zero PII)
  const suffix = randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
  const learnerId = `L_${suffix}`;
  const { rows: [cnt] } = await pool.query("SELECT count(*)::int AS c FROM learners");
  const nextNum = Number(cnt.c) + 1;
  const handle = `CAND-${String(nextNum).padStart(3, "0")}-${suffix.slice(0, 2)}`;

  await pool.query(
    `INSERT INTO learners
      (learner_id, handle, preferred_language, device, connectivity, weekly_hours, target_role, claimed_skills, artefacts, theta, data_origin)
     VALUES ($1,$2,$3,'mobile',$4,$5,$6,'{}','{}',0.0,'live_session')`,
    [learnerId, handle, langCode, connectivity, weeklyHours, targetRole]
  );

  const { hash, salt } = hashPin(d.pin);
  await pool.query(
    `INSERT INTO blind_auth (auth_id, role, learner_id, handle, pin_hash, pin_salt)
     VALUES ($1,'learner',$2,$3,$4,$5)`,
    [`auth_${suffix}`, learnerId, handle, hash, salt]
  );

  const user: BlindSessionUser = {
    role: "learner",
    learnerId,
    handle,
    dataOrigin: "live_session",
    preferences: {
      preferredLanguage: langCode,
      weeklyHours,
      targetRole,
      lowDataOnly: Boolean(d.lowDataOnly),
    },
  };
  const token = await buildSessionToken(user);
  return res.status(201).json({ token, user });
});

const LoginSchema = z.object({
  role: z.enum(["learner", "recruiter", "judge"]).default("learner"),
  identifier: z.string().optional(),
  pin: z.string().optional(),
  demo: z.boolean().optional(),
});

router.post("/auth/login", async (req, res) => {
  await ensureAuthTable();
  const parsed = LoginSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: "invalid_login", details: parsed.error.flatten() });
  }
  const { role, identifier, pin, demo } = parsed.data;

  if (role === "recruiter") {
    if (!demo && pin !== "2026" && pin !== "1234") {
      return res.status(401).json({ error: "invalid_credentials", hint: "Demo recruiter PIN is 2026" });
    }
    const user: BlindSessionUser = {
      role: "recruiter",
      learnerId: null,
      handle: "REC-BLIND-01",
      dataOrigin: "demo",
      preferences: {
        preferredLanguage: "en",
        weeklyHours: 6,
        targetRole: "J01",
        lowDataOnly: false,
      },
    };
    const token = await buildSessionToken(user);
    return res.json({ token, user });
  }

  if (role === "judge") {
    if (!demo && pin !== "2026" && pin !== "1234") {
      return res.status(401).json({ error: "invalid_credentials", hint: "Demo judge PIN is 2026" });
    }
    const l = await loadLearnerSession(identifier || "L001");
    const user: BlindSessionUser = {
      role: "judge",
      learnerId: l?.learner_id ?? "L001",
      handle: "JUDGE-VIEW",
      dataOrigin: "demo",
      preferences: {
        preferredLanguage: normalizeLangCode(l?.preferred_language),
        weeklyHours: Number(l?.weekly_hours ?? 6),
        targetRole: l?.target_role ?? "J01",
        lowDataOnly: isLowData(l?.connectivity),
      },
    };
    const token = await buildSessionToken(user);
    return res.json({ token, user });
  }

  // Learner login
  const key = (identifier || "L001").trim();
  const learner = await loadLearnerSession(key);
  if (!learner) {
    return res.status(404).json({ error: "learner_not_found" });
  }

  const authRow = await pool.query(
    "SELECT pin_hash, pin_salt FROM blind_auth WHERE learner_id = $1",
    [learner.learner_id]
  );

  if (authRow.rows[0]) {
    if (!demo && (!pin || !verifyPin(pin, authRow.rows[0].pin_hash, authRow.rows[0].pin_salt))) {
      return res.status(401).json({ error: "invalid_pin" });
    }
  } else {
    // Seeded synthetic learners (L001..L120) use demo PIN 1234 unless demo=true
    if (!demo && pin !== "1234") {
      return res.status(401).json({ error: "invalid_pin", hint: "Seeded demo learners use PIN 1234" });
    }
  }

  const user: BlindSessionUser = {
    role: "learner",
    learnerId: learner.learner_id,
    handle: learner.handle,
    dataOrigin: learner.data_origin,
    preferences: {
      preferredLanguage: normalizeLangCode(learner.preferred_language),
      weeklyHours: Number(learner.weekly_hours ?? 6),
      targetRole: learner.target_role ?? "J01",
      lowDataOnly: isLowData(learner.connectivity),
    },
  };
  const token = await buildSessionToken(user);
  return res.json({ token, user });
});

async function readSessionFromReq(req: { headers: Record<string, string | string[] | undefined> }) {
  const authHeader = req.headers.authorization;
  const raw =
    typeof authHeader === "string" && authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : typeof req.headers["x-session-token"] === "string"
        ? req.headers["x-session-token"].trim()
        : "";
  if (!raw) return null;
  const verified = await verifyJws(raw);
  if (!verified.valid || !verified.payload) return null;
  const p = verified.payload;
  if (p.typ !== "skillproof_session") return null;
  if (typeof p.exp === "number" && p.exp < Math.floor(Date.now() / 1000)) return null;
  const role = p.role === "recruiter" || p.role === "judge" ? p.role : "learner";
  return {
    role: role as SessionRole,
    learnerId: typeof p.learnerId === "string" ? p.learnerId : null,
    handle: typeof p.handle === "string" ? p.handle : "CAND-001",
  };
}

router.get("/auth/me", async (req, res) => {
  const sess = await readSessionFromReq(req);
  if (!sess) return res.status(401).json({ authenticated: false, error: "unauthorized" });

  let prefs: BlindSessionUser["preferences"] = {
    preferredLanguage: "en",
    weeklyHours: 6,
    targetRole: "J01",
    lowDataOnly: false,
  };
  let dataOrigin: BlindSessionUser["dataOrigin"] = "demo";

  if (sess.learnerId) {
    const l = await loadLearnerSession(sess.learnerId);
    if (l) {
      dataOrigin = l.data_origin;
      prefs = {
        preferredLanguage: normalizeLangCode(l.preferred_language),
        weeklyHours: Number(l.weekly_hours ?? 6),
        targetRole: l.target_role ?? "J01",
        lowDataOnly: isLowData(l.connectivity),
      };
    }
  }

  return res.json({
    authenticated: true,
    user: {
      role: sess.role,
      learnerId: sess.learnerId,
      handle: sess.handle,
      dataOrigin,
      preferences: prefs,
    },
  });
});

const PrefSchema = z.object({
  preferredLanguage: z.enum(["en", "kn", "hi"]).optional(),
  weeklyHours: z.number().int().min(1).max(40).optional(),
  targetRole: z.string().optional(),
  lowDataOnly: z.boolean().optional(),
});

router.patch("/auth/preferences", async (req, res) => {
  const sess = await readSessionFromReq(req);
  if (!sess) return res.status(401).json({ error: "unauthorized" });
  const parsed = PrefSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "invalid_preferences" });

  if (sess.learnerId) {
    const d = parsed.data;
    if (d.preferredLanguage) {
      await pool.query("UPDATE learners SET preferred_language = $1 WHERE learner_id = $2", [
        d.preferredLanguage,
        sess.learnerId,
      ]);
    }
    if (typeof d.weeklyHours === "number") {
      await pool.query("UPDATE learners SET weekly_hours = $1 WHERE learner_id = $2", [
        d.weeklyHours,
        sess.learnerId,
      ]);
    }
    if (d.targetRole) {
      await pool.query("UPDATE learners SET target_role = $1 WHERE learner_id = $2", [
        d.targetRole,
        sess.learnerId,
      ]);
    }
    if (typeof d.lowDataOnly === "boolean") {
      await pool.query("UPDATE learners SET connectivity = $1 WHERE learner_id = $2", [
        d.lowDataOnly ? "low" : "normal",
        sess.learnerId,
      ]);
    }
  }
  return res.json({ ok: true });
});

export default router;
