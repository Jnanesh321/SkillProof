import { Router } from "express";
import { pool } from "../db.js";
import { patchRouterAsync } from "../safeRouter.js";

const router = patchRouterAsync(Router());

router.get("/roles", async (_req, res) => {
  const { rows: roles } = await pool.query(
    "SELECT role_id, title, jd_text, source FROM roles ORDER BY role_id ASC"
  );
  const { rows: reqSkills } = await pool.query(
    `SELECT rs.role_id, rs.skill_id, s.name, rs.min_level
     FROM role_skills rs
     JOIN skills s ON s.skill_id = rs.skill_id
     ORDER BY rs.role_id, rs.skill_id`
  );
  const byRole = new Map<string, typeof reqSkills>();
  for (const rs of reqSkills) {
    if (!byRole.has(rs.role_id)) byRole.set(rs.role_id, []);
    byRole.get(rs.role_id)!.push(rs);
  }
  res.json({
    roles: roles.map((r) => ({
      ...r,
      required_skills: (byRole.get(r.role_id) ?? []).map((s) => ({
        skill_id: s.skill_id,
        name: s.name,
        min_level: s.min_level,
      })),
    })),
  });
});

router.get("/skills", async (_req, res) => {
  const { rows } = await pool.query(
    "SELECT skill_id, name, category, prerequisites, aliases, source FROM skills ORDER BY skill_id ASC"
  );
  res.json({ skills: rows });
});

router.get("/prompts", async (_req, res) => {
  const { rows } = await pool.query(
    "SELECT prompt_id, skill_id, prompt_text, rubric_ref, is_followup, source FROM prompts ORDER BY prompt_id ASC"
  );
  res.json({ prompts: rows });
});

export default router;
