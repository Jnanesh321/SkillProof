import assert from "node:assert/strict";
import { pool } from "../src/db.js";
import { generateRoadmap } from "../src/roadmap.js";

async function main() {
  const testLearner = "L_NULL_TEST";
  try {
    await pool.query("DELETE FROM learners WHERE learner_id = $1", [testLearner]);
    await pool.query(
      `INSERT INTO learners (learner_id, handle, preferred_language, connectivity, weekly_hours, target_role, theta, data_origin)
       VALUES ($1, 'CAND-NULL-T', 'en', 'low', 6, 'J01', 0.0, 'synthetic_seed')`,
      [testLearner]
    );

    // 1. Insert synthetic_seed baseline row with created_at = NULL (level 1)
    await pool.query(
      `INSERT INTO skill_evidence (learner_id, skill_id, level, evidence_type, explanation, data_origin, created_at)
       VALUES ($1, 'S05', 1, 'baseline_seed', '{"note":"seed baseline"}'::jsonb, 'synthetic_seed', NULL)`,
      [testLearner]
    );

    // 2. Insert newer live_session row for same learner & skill (level 3)
    await pool.query(
      `INSERT INTO skill_evidence (learner_id, skill_id, level, evidence_type, explanation, data_origin, created_at)
       VALUES ($1, 'S05', 3, 'open_answer', '{"note":"live session"}'::jsonb, 'live_session', now())`,
      [testLearner]
    );

    // Assertion A: v_blind_learners picks live level (3), NOT NULL baseline (1)
    const blindRes = await pool.query(
      "SELECT verified_levels FROM v_blind_learners WHERE learner_id = $1",
      [testLearner]
    );
    assert.equal(
      Number(blindRes.rows[0].verified_levels.S05),
      3,
      "v_blind_learners must pick live_session level 3 over NULL-date baseline 1"
    );

    // Assertion B: roadmap current level for S05 is 3 (met against J01 min_level=2)
    const roadmap = await generateRoadmap(testLearner, "J01", "en");
    assert.ok(roadmap, "Roadmap should exist");
    const s05 = roadmap.skills.find((s) => s.skillId === "S05");
    assert.ok(s05, "S05 should be in J01 roadmap");
    assert.equal(s05.current, 3, "Roadmap must pick live_session level 3");
    assert.equal(s05.status, "met", "S05 should be met at level 3");

    // Assertion C: latest skill_evidence query picks live_session level 3
    const evRes = await pool.query(
      `SELECT DISTINCT ON (skill_id) skill_id, level, data_origin
       FROM skill_evidence WHERE learner_id = $1
       ORDER BY skill_id, created_at DESC NULLS LAST, id DESC`,
      [testLearner]
    );
    assert.equal(evRes.rows[0].level, 3);
    assert.equal(evRes.rows[0].data_origin, "live_session");

    // Assertion D: growth timeline lists baseline (NULL created_at) FIRST and live_session SECOND
    const growthRes = await pool.query(
      `SELECT skill_id, level, data_origin, created_at
       FROM skill_evidence WHERE learner_id = $1
       ORDER BY (data_origin = 'synthetic_seed') DESC, created_at ASC NULLS FIRST, id ASC`,
      [testLearner]
    );
    assert.equal(growthRes.rows.length, 2);
    assert.equal(growthRes.rows[0].data_origin, "synthetic_seed");
    assert.equal(growthRes.rows[0].created_at, null);
    assert.equal(growthRes.rows[1].data_origin, "live_session");
    assert.equal(growthRes.rows[1].level, 3);

    console.log("NULL-ordering regression tests passed");
  } finally {
    await pool.query("DELETE FROM learners WHERE learner_id = $1", [testLearner]);
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
