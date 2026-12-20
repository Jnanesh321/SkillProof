import { readFileSync } from "node:fs";
import { Router } from "express";
import { DATA_DIR, pool } from "../db.js";
import { patchRouterAsync } from "../safeRouter.js";

const router = patchRouterAsync(Router());

type PresetQuery = { query_id: string; need: string };

const PRESET_FILTERS: Record<string, { roleId: string; skills: string[]; lang?: string }> = {
  Q1: { roleId: "J01", skills: ["S01", "S05"] },
  Q2: { roleId: "J03", skills: ["S10", "S16"], lang: "Hindi" },
  Q3: { roleId: "J05", skills: ["S23", "S24"] },
  Q4: { roleId: "J04", skills: ["S09", "S30", "S31"] },
  Q5: { roleId: "J02", skills: ["S02", "S03", "S29"] },
  Q6: { roleId: "J06", skills: ["S24", "S16"], lang: "Kannada" },
};

router.get("/recruiter/presets", (_req, res) => {
  const presets = JSON.parse(
    readFileSync(`${DATA_DIR}/employers/recruiter_queries.json`, "utf8")
  ) as PresetQuery[];
  res.json({
    presets: presets.map((p) => ({
      ...p,
      filter: PRESET_FILTERS[p.query_id] ?? null,
    })),
  });
});

// STRICTLY BLIND: reads ONLY v_blind_learners (zero name, gender, college_tier, marks_percent)
router.get("/recruiter/search", async (req, res) => {
  const roleId = typeof req.query.roleId === "string" && req.query.roleId.trim() ? req.query.roleId.trim() : null;
  const lang = typeof req.query.lang === "string" && req.query.lang.trim() ? req.query.lang.trim() : null;
  const skillsParam = typeof req.query.skills === "string" && req.query.skills.trim()
    ? req.query.skills.split(",").map((s) => s.trim()).filter(Boolean)
    : [];
  const limit = Math.min(50, Math.max(1, Number(req.query.limit ?? 20) || 20));

  const { rows } = await pool.query(
    `SELECT learner_id, handle, preferred_language, device, connectivity, weekly_hours,
            target_role, theta, data_origin, verified_levels
     FROM v_blind_learners
     WHERE ($1::text IS NULL OR preferred_language ILIKE $1)
     LIMIT 120`,
    [lang]
  );

  // If roleId is given, score candidates by verified role-skill match
  let roleReqs: { skill_id: string; min_level: number }[] = [];
  if (roleId) {
    const rRes = await pool.query(
      "SELECT skill_id, min_level FROM role_skills WHERE role_id = $1",
      [roleId]
    );
    roleReqs = rRes.rows;
  }

  const ranked = rows
    .map((row) => {
      const levels = (row.verified_levels ?? {}) as Record<string, number>;
      let matchScore = 0;

      if (roleReqs.length > 0) {
        let sum = 0;
        for (const reqSkill of roleReqs) {
          const got = Number(levels[reqSkill.skill_id] ?? 0);
          sum += Math.min(1, got / Math.max(1, reqSkill.min_level));
        }
        matchScore = sum / roleReqs.length;
      } else if (skillsParam.length > 0) {
        let sum = 0;
        for (const sid of skillsParam) {
          sum += Math.min(1, Number(levels[sid] ?? 0) / 2);
        }
        matchScore = sum / skillsParam.length;
      } else {
        const vals = Object.values(levels);
        matchScore = vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / (vals.length * 4) : 0;
      }

      if (roleId && row.target_role === roleId) {
        matchScore = Math.min(1, matchScore + 0.1);
      }

      return {
        learnerId: row.learner_id,
        handle: row.handle,
        preferredLanguage: row.preferred_language,
        targetRole: row.target_role,
        weeklyHours: row.weekly_hours,
        theta: Number(row.theta),
        verifiedLevels: levels,
        matchScore: Number(matchScore.toFixed(2)),
        dataOrigin: row.data_origin,
      };
    })
    .sort((a, b) => b.matchScore - a.matchScore || b.theta - a.theta)
    .slice(0, limit);

  res.json({
    blindMode: true,
    excludedFields: ["first_name", "gender", "college_tier", "marks_percent"],
    roleId,
    lang,
    count: ranked.length,
    candidates: ranked,
  });
});

// Blind skill growth timeline (baseline synthetic_seed + live_session evidence)
router.get("/learners/:id/growth", async (req, res) => {
  const { id } = req.params;
  const lRes = await pool.query(
    "SELECT learner_id, handle, target_role, data_origin FROM learners WHERE learner_id = $1",
    [id]
  );
  if (!lRes.rows[0]) return res.status(404).json({ error: "learner_not_found" });

  const evRes = await pool.query(
    `SELECT se.skill_id, s.name AS skill_name, se.level, se.evidence_type, se.data_origin, se.created_at
     FROM skill_evidence se
     JOIN skills s ON s.skill_id = se.skill_id
     WHERE se.learner_id = $1
     ORDER BY (se.data_origin = 'synthetic_seed') DESC, se.created_at ASC NULLS FIRST, se.id ASC`,
    [id]
  );

  const baselineRows = evRes.rows.filter((r) => r.data_origin === "synthetic_seed");
  const liveRows = evRes.rows.filter((r) => r.data_origin === "live_session");
  const avg = (arr: typeof evRes.rows) =>
    arr.length ? Number((arr.reduce((s, r) => s + Number(r.level), 0) / arr.length).toFixed(2)) : null;

  res.json({
    learnerId: lRes.rows[0].learner_id,
    handle: lRes.rows[0].handle,
    targetRole: lRes.rows[0].target_role,
    note: "Kit past_attempts.csv has no timestamps; baseline rows are tagged synthetic_seed.",
    summary: [
      { stage: "baseline", dataOrigin: "synthetic_seed", avgLevel: avg(baselineRows), count: baselineRows.length },
      { stage: "live", dataOrigin: "live_session", avgLevel: avg(liveRows), count: liveRows.length },
    ],
    timeline: evRes.rows,
  });
});

export default router;
