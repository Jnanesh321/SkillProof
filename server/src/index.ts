import { randomUUID } from "node:crypto";
import express from "express";
import cors from "cors";
import { z } from "zod";
import { pool } from "./db.js";
import {
  publicJwks,
  publicKeyPem,
  sha256Hex,
  signJws,
  verifyJws,
} from "./credential.js";
import {
  checkRecallCorrectness,
  evaluateAdvisoryAntiCheat,
  recallThetaToLevel,
  selectNextStep,
  updateTheta,
} from "./adaptive.js";
import { scoreOpenAnswer, SupportedLang, getSampleValidationMeta, isLlmConfigured } from "./scorer.js";
import { generateRoadmap } from "./roadmap.js";
import { getCoverageStats, runFairnessAudit, runHoldoutCalibration } from "./fairness.js";
import catalogRouter from "./routes/catalog.js";
import recruiterRouter from "./routes/recruiter.js";
import authRouter from "./routes/auth.js";
import { patchRouterAsync } from "./safeRouter.js";

process.on("unhandledRejection", (reason) => {
  console.error("[unhandledRejection]", reason);
});
process.on("uncaughtException", (err) => {
  console.error("[uncaughtException]", err);
});

const app = express();
patchRouterAsync(app as unknown as express.Router);
const rawCors = process.env.CORS_ORIGIN?.trim();
const allowedOrigins =
  !rawCors || rawCors === "*"
    ? null
    : rawCors
        .split(",")
        .map((s) => s.trim().replace(/\/+$/, ""))
        .filter(Boolean);

const corsMiddleware = cors({
  origin: allowedOrigins
    ? (origin, cb) => {
        const clean = origin?.replace(/\/+$/, "");
        if (!clean || allowedOrigins.includes(clean)) {
          cb(null, true);
        } else {
          cb(new Error(`Origin ${origin} not allowed by CORS`));
        }
      }
    : true, // Reflect request origin cleanly when CORS_ORIGIN is '*' or unset
  methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Session-Token"],
  optionsSuccessStatus: 204,
});

app.use(corsMiddleware, express.json({ limit: "256kb" }));

const wrap =
  (fn: express.RequestHandler): express.RequestHandler =>
  (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };

app.get("/", (_req, res) => {
  res.json({ ok: true, service: "skillproof-api" });
});

// --- Health ---
app.get(
  "/api/health",
  wrap(async (_req, res) => {
    try {
      const { rows: [c] } = await pool.query(`
        SELECT
          (SELECT count(*)::int FROM skills) AS skills,
          (SELECT count(*)::int FROM items) AS items,
          (SELECT count(*)::int FROM prompts) AS prompts
      `);
      res.json({
        ok: true,
        skills: c.skills,
        items: c.items,
        prompts: c.prompts,
        llmConfigured: isLlmConfigured(),
        sampleAnswers: getSampleValidationMeta(),
      });
    } catch (err) {
      console.error("[health db error]", err);
      res.status(503).json({
        ok: false,
        error: "database_unavailable_or_unseeded",
        llmConfigured: isLlmConfigured(),
      });
    }
  })
);

app.use("/api", catalogRouter);
app.use("/api", recruiterRouter);
app.use("/api", authRouter);

// --- M1: Adaptive Assessment & Explainable Open-Answer Scoring ---
const StartSchema = z.object({
  learnerId: z.string().min(1).default("L001"),
  roleId: z.string().optional(),
  preferredLang: z.enum(["en", "hi", "kn"]).optional(),
  forceOpenPromptId: z.string().optional(),
});

async function handleNext(req: express.Request, res: express.Response) {
  const parsed = StartSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "invalid_request", details: parsed.error.flatten() });
  if (parsed.data.forceOpenPromptId) {
    const lRes = await pool.query("SELECT theta, target_role FROM learners WHERE learner_id = $1", [parsed.data.learnerId]);
    if (!lRes.rows[0]) return res.status(404).json({ error: "learner_not_found" });
    const pRes = await pool.query(
      "SELECT prompt_id, skill_id, prompt_text, source FROM prompts WHERE prompt_id = $1",
      [parsed.data.forceOpenPromptId]
    );
    if (!pRes.rows[0]) return res.status(404).json({ error: "prompt_not_found" });
    return res.json({
      kind: "open_answer",
      theta: Number(lRes.rows[0].theta ?? 0),
      roleId: parsed.data.roleId || lRes.rows[0].target_role || "J01",
      followupReason: null,
      prompt: pRes.rows[0],
    });
  }
  const next = await selectNextStep(parsed.data.learnerId, parsed.data.roleId);
  if (!next) return res.status(404).json({ error: "learner_not_found" });
  return res.json(next);
}

app.post("/api/assess/start", handleNext);
app.post("/api/assess/next", handleNext);

const AnswerSchema = z.object({
  clientResponseId: z.string().min(1),
  learnerId: z.string().min(1),
  itemId: z.string().nullable().optional(),
  promptId: z.string().nullable().optional(),
  answerText: z.string(),
  lang: z.enum(["en", "hi", "kn"]).default("en"),
  signals: z
    .object({
      dwellMs: z.number().nonnegative().optional(),
      tabBlurCount: z.number().int().nonnegative().optional(),
      pasteCount: z.number().int().nonnegative().optional(),
    })
    .optional(),
});

async function getSkillEvidenceCount(learnerId: string, skillId: string): Promise<number> {
  const { rows } = await pool.query(
    `SELECT count(*)::int AS cnt
     FROM attempts a
     LEFT JOIN items i ON i.item_id = a.item_id
     LEFT JOIN prompts p ON p.prompt_id = a.prompt_id
     WHERE a.learner_id = $1 AND COALESCE(i.skill_id, p.skill_id) = $2`,
    [learnerId, skillId]
  );
  return Number(rows[0]?.cnt ?? 0);
}

app.post("/api/assess/answer", async (req, res) => {
  const parsed = AnswerSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "invalid_request", details: parsed.error.flatten() });
  const { clientResponseId, learnerId, itemId, promptId, answerText, lang, signals } = parsed.data;
  if (!itemId && !promptId) return res.status(400).json({ error: "itemId_or_promptId_required" });

  // Idempotency check
  const existing = await pool.query(
    "SELECT * FROM attempts WHERE client_response_id = $1",
    [clientResponseId]
  );
  if (existing.rows[0]) {
    const a = existing.rows[0];
    const lRes = await pool.query("SELECT theta FROM learners WHERE learner_id = $1", [learnerId]);
    return res.json({
      idempotentReplay: true,
      skillId: null,
      newTheta: Number(lRes.rows[0]?.theta ?? 0),
      awardedLevel: a.rubric_score ?? (a.correct ? 2 : 0),
      correct: a.correct,
      scorerMode: a.scorer_mode,
      rubricScore: a.rubric_score,
      reasoning: a.rubric_reasoning,
      evidenceQuotes: a.evidence_quotes ?? [],
      aiAdvisoryFlag: a.ai_advisory_flag,
      followupPromptId: a.ai_advisory_flag ? "P3" : null,
    });
  }

  const lRes = await pool.query(
    "SELECT learner_id, theta FROM learners WHERE learner_id = $1",
    [learnerId]
  );
  if (!lRes.rows[0]) return res.status(404).json({ error: "learner_not_found" });
  const curTheta = Number(lRes.rows[0].theta ?? 0);

  // Branch A: Open-answer prompt (identity-blind scorer, can reach Level 0-4)
  if (promptId) {
    const pRes = await pool.query(
      "SELECT prompt_id, skill_id, source FROM prompts WHERE prompt_id = $1",
      [promptId]
    );
    if (!pRes.rows[0]) return res.status(404).json({ error: "prompt_not_found" });
    const prompt = pRes.rows[0];

    const scored = await scoreOpenAnswer(promptId, answerText, lang as SupportedLang);
    const advisory = evaluateAdvisoryAntiCheat(answerText, signals);
    const newTheta = Math.max(-3, Math.min(3, Number((curTheta + (scored.rubricScore - 2) * 0.25).toFixed(3))));
    const skillId = prompt.skill_id ?? "S17";

    await pool.query(
      `INSERT INTO attempts
        (client_response_id, learner_id, prompt_id, answer_text, lang, dwell_ms, tab_blur_count, paste_count,
         ai_advisory_flag, rubric_score, rubric_reasoning, evidence_quotes, scorer_mode, data_origin, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,'live_session',now())`,
      [
        clientResponseId,
        learnerId,
        promptId,
        answerText,
        lang,
        Math.round(signals?.dwellMs ?? 0),
        signals?.tabBlurCount ?? 0,
        signals?.pasteCount ?? 0,
        advisory.aiAdvisoryFlag,
        scored.rubricScore,
        scored.reasoning,
        JSON.stringify(scored.evidenceQuotes),
        scored.scorerMode,
      ]
    );

    const evidenceCount = await getSkillEvidenceCount(learnerId, skillId);
    const confidence = evidenceCount <= 1 ? "low" : "normal";
    const lowConfidenceLabel = confidence === "low" ? "Low confidence: 1 question" : null;

    await pool.query("UPDATE learners SET theta = $1 WHERE learner_id = $2", [newTheta, learnerId]);
    await pool.query(
      `INSERT INTO skill_evidence (learner_id, skill_id, level, evidence_type, explanation, data_origin)
       VALUES ($1,$2,$3,'open_answer',$4::jsonb,'live_session')`,
      [
        learnerId,
        skillId,
        scored.rubricScore,
        JSON.stringify({
          promptId,
          rubricScore: scored.rubricScore,
          scorerMode: scored.scorerMode,
          cached: scored.cached,
          criterionMet: scored.criterionMet,
          missingForNext: scored.missingForNext,
          reasoning: scored.reasoning,
          evidenceQuotes: scored.evidenceQuotes,
          aiAdvisoryFlag: advisory.aiAdvisoryFlag,
          evidenceCount,
          confidence,
          lowConfidenceLabel,
          source: prompt.source,
        }),
      ]
    );

    return res.json({
      idempotentReplay: false,
      skillId,
      newTheta,
      awardedLevel: scored.rubricScore,
      maxLevelCap: 4,
      correct: null,
      scorerMode: scored.scorerMode,
      cached: scored.cached,
      rubricScore: scored.rubricScore,
      criterionMet: scored.criterionMet,
      missingForNext: scored.missingForNext,
      reasoning: scored.reasoning,
      evidenceQuotes: scored.evidenceQuotes,
      evidenceCount,
      confidence,
      lowConfidenceLabel,
      aiAdvisoryFlag: advisory.aiAdvisoryFlag,
      advisoryReason: advisory.reason,
      followupPromptId: advisory.aiAdvisoryFlag && promptId !== "P3" ? "P3" : null,
      source: prompt.source,
    });
  }

  // Branch B: Recall / predict_output item (strictly capped at Level 2)
  const iRes = await pool.query(
    "SELECT item_id, skill_id, answer_key, difficulty, max_level, source FROM items WHERE item_id = $1",
    [itemId]
  );
  if (!iRes.rows[0]) return res.status(404).json({ error: "item_not_found" });
  const item = iRes.rows[0];
  const correct = checkRecallCorrectness(answerText, item.answer_key ?? "");
  const newTheta = updateTheta(curTheta, Number(item.difficulty), correct);
  const awardedLevel = Math.min(Number(item.max_level ?? 2), recallThetaToLevel(newTheta, correct));
  const reasoning = correct
    ? `Matched expected output/concept (${item.answer_key}). Recall items are capped at Level 2 — answer an open prompt for Level 3–4.`
    : `Expected "${item.answer_key}". Difficulty adapts downward based on Rasch/IRT-lite update.`;

  await pool.query(
    `INSERT INTO attempts
      (client_response_id, learner_id, item_id, correct, answer_text, lang, dwell_ms, tab_blur_count, paste_count,
       ai_advisory_flag, rubric_score, rubric_reasoning, evidence_quotes, scorer_mode, data_origin, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,FALSE,$10,$11,'[]'::jsonb,'exact','live_session',now())`,
    [
      clientResponseId,
      learnerId,
      item.item_id,
      correct,
      answerText,
      lang,
      Math.round(signals?.dwellMs ?? 0),
      signals?.tabBlurCount ?? 0,
      signals?.pasteCount ?? 0,
      awardedLevel,
      reasoning,
    ]
  );

  const evidenceCount = await getSkillEvidenceCount(learnerId, item.skill_id);
  const confidence = evidenceCount <= 1 ? "low" : "normal";
  const lowConfidenceLabel = confidence === "low" ? "Low confidence: 1 question" : null;

  await pool.query("UPDATE learners SET theta = $1 WHERE learner_id = $2", [newTheta, learnerId]);
  await pool.query(
    `INSERT INTO skill_evidence (learner_id, skill_id, level, evidence_type, explanation, data_origin)
     VALUES ($1,$2,$3,'recall',$4::jsonb,'live_session')`,
    [
      learnerId,
      item.skill_id,
      awardedLevel,
      JSON.stringify({
        itemId: item.item_id,
        correct,
        difficulty: item.difficulty,
        thetaAfter: newTheta,
        maxLevelCap: 2,
        reasoning,
        evidenceCount,
        confidence,
        lowConfidenceLabel,
        source: item.source,
      }),
    ]
  );

  return res.json({
    idempotentReplay: false,
    skillId: item.skill_id,
    newTheta,
    awardedLevel,
    maxLevelCap: 2,
    correct,
    scorerMode: "exact",
    rubricScore: awardedLevel,
    reasoning,
    evidenceQuotes: [],
    evidenceCount,
    confidence,
    lowConfidenceLabel,
    aiAdvisoryFlag: false,
    advisoryReason: null,
    followupPromptId: null,
    source: item.source,
  });
});

// --- Blind Learner Profile (zero PII/marks/college_tier) ---
app.get("/api/profile/:learnerId", async (req, res) => {
  const { learnerId } = req.params;
  const lRes = await pool.query(
    "SELECT learner_id, handle, preferred_language, target_role, weekly_hours, connectivity, theta, data_origin FROM learners WHERE learner_id = $1",
    [learnerId]
  );
  if (!lRes.rows[0]) return res.status(404).json({ error: "learner_not_found" });
  const l = lRes.rows[0];

  const evRes = await pool.query(
    `SELECT DISTINCT ON (se.skill_id)
       se.skill_id, s.name, se.level, se.evidence_type, se.explanation, se.data_origin, se.created_at
     FROM skill_evidence se
     JOIN skills s ON s.skill_id = se.skill_id
     WHERE se.learner_id = $1
     ORDER BY se.skill_id, se.created_at DESC NULLS LAST, se.id DESC`,
    [learnerId]
  );

  const growthRes = await pool.query(
    `SELECT data_origin, ROUND(AVG(level)::numeric, 2)::float AS avg_level, count(*)::int AS skill_count
     FROM skill_evidence WHERE learner_id = $1 GROUP BY data_origin`,
    [learnerId]
  );

  res.json({
    learnerId: l.learner_id,
    handle: l.handle,
    preferredLanguage: l.preferred_language,
    targetRole: l.target_role,
    weeklyHours: l.weekly_hours,
    connectivity: l.connectivity,
    theta: Number(l.theta),
    dataOrigin: l.data_origin,
    skills: evRes.rows.map((r) => ({
      skillId: r.skill_id,
      name: r.name,
      level: r.level,
      evidenceType: r.evidence_type,
      explanation: r.explanation,
      dataOrigin: r.data_origin,
      createdAt: r.created_at,
    })),
    growth: growthRes.rows,
  });
});

// --- M2: Gap Map & Week-by-Week Roadmap ---
app.post("/api/roadmap/generate", async (req, res) => {
  const { learnerId = "L001", roleId, preferredLang, preferredLanguage, weeklyHours, lowDataOnly } = req.body ?? {};
  const parsedHours =
    typeof weeklyHours === "number"
      ? weeklyHours
      : typeof weeklyHours === "string" && weeklyHours.trim()
        ? Number(weeklyHours)
        : undefined;
  const parsedLowData =
    typeof lowDataOnly === "boolean" ? lowDataOnly : undefined;
  const plan = await generateRoadmap(
    String(learnerId),
    roleId,
    preferredLang ?? preferredLanguage,
    { weeklyHours: parsedHours, lowDataOnly: parsedLowData }
  );
  if (!plan) return res.status(404).json({ error: "learner_not_found" });
  res.json(plan);
});

app.get("/api/roadmap/:learnerId", async (req, res) => {
  const roleId = typeof req.query.roleId === "string" ? req.query.roleId : undefined;
  const preferredLang = typeof req.query.lang === "string" ? req.query.lang : undefined;
  const weeklyHours =
    typeof req.query.weeklyHours === "string" && req.query.weeklyHours.trim()
      ? Number(req.query.weeklyHours)
      : undefined;
  const lowDataOnly =
    req.query.lowDataOnly === "true"
      ? true
      : req.query.lowDataOnly === "false"
        ? false
        : undefined;
  const plan = await generateRoadmap(req.params.learnerId, roleId, preferredLang, {
    weeklyHours,
    lowDataOnly,
  });
  if (!plan) return res.status(404).json({ error: "learner_not_found" });
  res.json(plan);
});

// --- M3: Ed25519 JWS Credentials (jose) + Public Verify + Tamper Test ---
app.get("/.well-known/jwks.json", async (_req, res) => res.json(await publicJwks()));
app.get("/api/public-key", (_req, res) => res.type("text/plain").send(publicKeyPem()));

async function handleIssueCredential(req: express.Request, res: express.Response) {
  const { learnerId = "L001", roleId } = req.body ?? {};
  const lRes = await pool.query(
    "SELECT learner_id, handle, target_role, data_origin FROM learners WHERE learner_id = $1",
    [learnerId]
  );
  if (!lRes.rows[0]) return res.status(404).json({ error: "learner_not_found" });
  const l = lRes.rows[0];
  const resolvedRole = roleId || l.target_role || "J01";

  const evRes = await pool.query(
    `SELECT DISTINCT ON (se.skill_id) se.skill_id, s.name, se.level, se.evidence_type, se.data_origin, se.explanation
     FROM skill_evidence se JOIN skills s ON s.skill_id = se.skill_id
     WHERE se.learner_id = $1
     ORDER BY se.skill_id, se.created_at DESC NULLS LAST, se.id DESC`,
    [learnerId]
  );

  const countRes = await pool.query(
    `SELECT COALESCE(i.skill_id, p.skill_id) AS skill_id, count(*)::int AS cnt
     FROM attempts a
     LEFT JOIN items i ON i.item_id = a.item_id
     LEFT JOIN prompts p ON p.prompt_id = a.prompt_id
     WHERE a.learner_id = $1
     GROUP BY COALESCE(i.skill_id, p.skill_id)`,
    [learnerId]
  );
  const countMap = new Map<string, number>();
  for (const row of countRes.rows) {
    if (row.skill_id) countMap.set(row.skill_id, Number(row.cnt));
  }

  const verifiedSkills = evRes.rows.map((r) => {
    const explanation = r.explanation as { evidenceQuotes?: unknown; items_count?: number; evidenceCount?: number } | null;
    const evidenceQuotes = Array.isArray(explanation?.evidenceQuotes)
      ? explanation.evidenceQuotes
          .filter((quote): quote is string => typeof quote === "string" && quote.trim().length > 0)
          .slice(0, 2)
          .map((quote) => quote.slice(0, 140))
      : [];
    const cnt = countMap.get(r.skill_id) ?? explanation?.evidenceCount ?? explanation?.items_count ?? 1;
    const confidence = cnt <= 1 ? "low" : "normal";
    return {
      skill_id: r.skill_id,
      name: r.name,
      level: Number(r.level),
      evidence_type: r.evidence_type,
      data_origin: r.data_origin,
      evidence_count: cnt,
      confidence,
      confidence_label: confidence === "low" ? "Low confidence: 1 question" : null,
      evidence_quotes: evidenceQuotes,
    };
  });
  const evidenceDigest = sha256Hex(verifiedSkills);
  const id = `sp_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const issuedAt = new Date().toISOString();
  const dataOrigin = l.data_origin === "synthetic_seed" ? "demo_synthetic" : "live_session";

  // STRICTLY ZERO PII: no first_name, gender, college_tier, or marks_percent
  const payload = {
    cred_id: id,
    handle: l.handle,
    role_id: resolvedRole,
    verified_skills: verifiedSkills,
    evidence_digest: evidenceDigest,
    issued_at: issuedAt,
    data_origin: dataOrigin,
  };

  const jws = await signJws(payload);
  await pool.query(
    `INSERT INTO credentials (id, learner_id, role_id, jws, payload, evidence_digest, data_origin, issued_at)
     VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8)`,
    [id, learnerId, resolvedRole, jws, JSON.stringify(payload), evidenceDigest, dataOrigin, issuedAt]
  );

  return res.status(201).json({
    id,
    jws,
    evidenceDigest,
    dataOrigin,
    verifyUrl: `/verify/${id}`,
    payload,
  });
}

app.post("/api/credentials/issue", handleIssueCredential);
app.post("/api/credentials", handleIssueCredential);

async function handleVerifyById(req: express.Request, res: express.Response) {
  const { rows } = await pool.query("SELECT * FROM credentials WHERE id = $1", [req.params.id]);
  if (!rows[0]) return res.status(404).json({ valid: false, reason: "not_found" });
  const row = rows[0];
  const check = await verifyJws(row.jws);
  return res.json({
    valid: check.valid,
    reason: check.reason ?? null,
    id: row.id,
    jws: row.jws,
    payload: row.payload,
    evidenceDigest: row.evidence_digest,
    dataOrigin: row.data_origin,
    issuedAt: row.issued_at,
  });
}

app.get("/api/credentials/verify/:id", handleVerifyById);
app.get("/api/verify/:id", handleVerifyById);

async function handleVerifyRaw(req: express.Request, res: express.Response) {
  const jws = typeof req.body?.jws === "string" ? req.body.jws.trim() : "";
  if (!jws) return res.status(400).json({ valid: false, reason: "missing_jws" });
  const result = await verifyJws(jws);
  return res.json(result);
}

app.post("/api/credentials/verify-raw", handleVerifyRaw);
app.post("/api/verify/raw", handleVerifyRaw);

// --- M5: Live Fairness Audit & Coverage ---
app.post("/api/fairness/run", async (req, res) => {
  const bypassCache = req.query.fresh === "true" || req.body?.fresh === true;
  const paceMs = Number(req.query.paceMs ?? req.body?.paceMs ?? 0) || 0;
  const report = await runFairnessAudit({ bypassCache, paceMs });
  res.json(report);
});

app.get("/api/fairness/calibration", async (req, res) => {
  const includeLoo = req.query.loo === "true" || req.query.mode === "both";
  const paceMs = Number(req.query.paceMs ?? 0) || 0;
  const cal = await runHoldoutCalibration(includeLoo, paceMs);
  res.json(cal);
});

app.get("/api/fairness/latest", async (_req, res) => {
  const { rows } = await pool.query(
    "SELECT run_id, scorer_mode, n_probes, max_delta, results, created_at FROM fairness_runs ORDER BY created_at DESC LIMIT 1"
  );
  const coverage = await getCoverageStats();
  if (!rows[0]) return res.json({ latest: null, coverage });
  const r = rows[0];
  res.json({
    latest: {
      runId: r.run_id,
      disclaimer: "Basic fairness check on 5 synthetic probe sets (n = 20), not proof of unbiasedness.",
      scorerMode: r.scorer_mode,
      nProbes: r.n_probes,
      maxDelta: r.max_delta,
      passed: r.max_delta === 0,
      sets: r.results,
      createdAt: r.created_at,
    },
    coverage,
  });
});

// Safe async error handler
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  res.status(500).json({ error: "internal_server_error" });
});

const port = Number(process.env.PORT) || 4000;
app.listen(port, "0.0.0.0", () => console.log(`api on :${port}`));
