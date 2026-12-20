import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "csv-parse/sync";
import { DATA_DIR, pool } from "./db.js";

const csv = (f: string): Record<string, string>[] =>
  parse(readFileSync(`${DATA_DIR}/${f}`, "utf8"), {
    columns: true,
    skip_empty_lines: true,
    bom: true,
    trim: true,
  });
const json = <T>(f: string): T =>
  JSON.parse(readFileSync(`${DATA_DIR}/${f}`, "utf8"));
const split = (s: string) => (s ? s.split(/[;,|\s]+/).filter(Boolean) : []);

// Authored gap items clearly flagged source='authored' (kit lacks items for 22/32 skills)
const AUTHORED_ITEMS = [
  { item_id: "A-I001", skill_id: "S04", type: "mcq", prompt: "Which Git command creates a new branch and switches to it immediately?", answer_key: "git checkout -b", difficulty: -0.4, max_level: 2 },
  { item_id: "A-I002", skill_id: "S05", type: "mcq", prompt: "In SQL, which clause filters grouped rows after GROUP BY?", answer_key: "HAVING", difficulty: 0.1, max_level: 2 },
  { item_id: "A-I003", skill_id: "S07", type: "mcq", prompt: "What Python built-in statement pauses execution for interactive debugging (Python 3.7+)?", answer_key: "breakpoint()", difficulty: 0.2, max_level: 2 },
  { item_id: "A-I004", skill_id: "S09", type: "mcq", prompt: "What is the term for testing the smallest individual unit or function of code?", answer_key: "unit testing", difficulty: -0.5, max_level: 2 },
  { item_id: "A-I005", skill_id: "S10", type: "mcq", prompt: "In Excel, which function counts cells matching a single condition?", answer_key: "COUNTIF", difficulty: -0.2, max_level: 2 },
  { item_id: "A-I006", skill_id: "S17", type: "mcq", prompt: "When explaining a technical idea to a non-technical user, what should you lead with?", answer_key: "analogy", difficulty: -0.3, max_level: 2 },
  { item_id: "A-I007", skill_id: "S23", type: "mcq", prompt: "When troubleshooting a laptop with no internet, what is the first quick check (layer 1/connection)?", answer_key: "wifi", difficulty: -0.6, max_level: 2 },
  { item_id: "A-I008", skill_id: "S32", type: "mcq", prompt: "What problem-solving step breaks a large task into smaller testable pieces?", answer_key: "decomposition", difficulty: 0.0, max_level: 2 },
  // Coverage additions for the remaining 14 unassessed role-required skills (J01-J08)
  { item_id: "A-I009", skill_id: "S16", type: "mcq", prompt: "In a clear bug report or client email, what two facts belong at the very top?", answer_key: "summary", difficulty: -0.3, max_level: 2 },
  { item_id: "A-I010", skill_id: "S24", type: "mcq", prompt: "When a customer is upset about a delay, what is the first step before troubleshooting?", answer_key: "acknowledge", difficulty: -0.4, max_level: 2 },
  { item_id: "A-I011", skill_id: "S25", type: "mcq", prompt: "In an IT helpdesk ticket, which field sets urgency based on user impact?", answer_key: "priority", difficulty: -0.2, max_level: 2 },
  { item_id: "A-I012", skill_id: "S06", type: "mcq", prompt: "Which data structure retrieves items in First-In, First-Out (FIFO) order?", answer_key: "queue", difficulty: -0.1, max_level: 2 },
  { item_id: "A-I013", skill_id: "S18", type: "mcq", prompt: "In team Git workflow, what lets teammates review your code before merging to main?", answer_key: "pull request", difficulty: -0.3, max_level: 2 },
  { item_id: "A-I014", skill_id: "S02", type: "mcq", prompt: "In JavaScript, which keyword declares a block-scoped variable that cannot be reassigned?", answer_key: "const", difficulty: -0.4, max_level: 2 },
  { item_id: "A-I015", skill_id: "S29", type: "mcq", prompt: "In responsive CSS, which layout system aligns items flexibly in 1D rows or columns?", answer_key: "flexbox", difficulty: -0.2, max_level: 2 },
  { item_id: "A-I016", skill_id: "S12", type: "mcq", prompt: "Before aggregating sales CSV rows, what should you remove or standardize first?", answer_key: "duplicates", difficulty: -0.2, max_level: 2 },
  { item_id: "A-I017", skill_id: "S13", type: "mcq", prompt: "Which chart type best compares sales trends over 12 consecutive months?", answer_key: "line chart", difficulty: -0.3, max_level: 2 },
  { item_id: "A-I018", skill_id: "S30", type: "mcq", prompt: "Testing just below, at, and just above an input limit is called what technique?", answer_key: "boundary", difficulty: 0.2, max_level: 2 },
  { item_id: "A-I019", skill_id: "S31", type: "mcq", prompt: "When verifying a form, checking exact error wording, spacing, and edge inputs tests what?", answer_key: "attention to detail", difficulty: -0.4, max_level: 2 },
  { item_id: "A-I020", skill_id: "S26", type: "mcq", prompt: "What short document captures who needs a feature, what it does, and why?", answer_key: "requirements", difficulty: -0.2, max_level: 2 },
  { item_id: "A-I021", skill_id: "S27", type: "mcq", prompt: "Which visual diagram maps steps, decisions, and handoffs in a business process?", answer_key: "flowchart", difficulty: -0.3, max_level: 2 },
  { item_id: "A-I022", skill_id: "S28", type: "mcq", prompt: "Which HTTP status code indicates a newly created resource after a POST request?", answer_key: "201", difficulty: 0.1, max_level: 2 },
];

const AUTHORED_PROMPTS = [
  { prompt_id: "A-P001", skill_id: "S16", prompt_text: "A customer's payment succeeded twice. Write a short, calm 3-sentence update explaining what happened and next steps.", is_followup: false },
  { prompt_id: "A-P002", skill_id: "S24", prompt_text: "An angry user says the app froze during checkout. How do you respond first and collect details without blaming them?", is_followup: false },
];

const PROMPT_SKILL_MAP: Record<string, { skill_id: string; is_followup: boolean }> = {
  P1: { skill_id: "S05", is_followup: false },
  P2: { skill_id: "S11", is_followup: false },
  P3: { skill_id: "S17", is_followup: true },
};

async function main() {
  console.log(`Seeding from: ${DATA_DIR}`);
  await pool.query(readFileSync(resolve(process.cwd(), "schema.sql"), "utf8"));

  // 1. Skills (32)
  for (const r of csv("skills/taxonomy.csv")) {
    await pool.query(
      "INSERT INTO skills (skill_id, name, category, prerequisites, aliases, source) VALUES ($1,$2,$3,$4,$5,'kit')",
      [r.skill_id, r.skill, r.category, split(r.prerequisites), r.also_called]
    );
  }

  // 2. Roles (8) + role_skills
  type Role = { role_id: string; title: string; jd_text: string; required_skills: { skill_id: string; min_level: number }[] };
  for (const r of json<Role[]>("jobs/roles.json")) {
    await pool.query(
      "INSERT INTO roles (role_id, title, jd_text, source) VALUES ($1,$2,$3,'kit')",
      [r.role_id, r.title, r.jd_text]
    );
    for (const s of r.required_skills) {
      await pool.query(
        "INSERT INTO role_skills (role_id, skill_id, min_level) VALUES ($1,$2,$3)",
        [r.role_id, s.skill_id, s.min_level]
      );
    }
  }

  // 3. Kit items (40) + authored gap items (8)
  for (const r of csv("items/item_bank.csv")) {
    const itemType = r.type === "predict_output" || r.type === "mcq" || r.type === "open_answer" ? r.type : "mcq";
    await pool.query(
      "INSERT INTO items (item_id, skill_id, type, prompt, answer_key, difficulty, max_level, source) VALUES ($1,$2,$3,$4,$5,$6,2,'kit')",
      [r.item_id, r.skill_id, itemType, r.prompt, r.answer_key, Number(r.difficulty)]
    );
  }
  for (const a of AUTHORED_ITEMS) {
    await pool.query(
      "INSERT INTO items (item_id, skill_id, type, prompt, answer_key, difficulty, max_level, source) VALUES ($1,$2,$3,$4,$5,$6,$7,'authored')",
      [a.item_id, a.skill_id, a.type, a.prompt, a.answer_key, a.difficulty, a.max_level]
    );
  }

  // 4. Open-answer prompts (3 kit prompts: P1-P3 + authored prompts for high-frequency skills)
  const prompts = json<Record<string, string>>("answers/prompts.json");
  for (const [pid, text] of Object.entries(prompts)) {
    const meta = PROMPT_SKILL_MAP[pid] ?? { skill_id: null, is_followup: false };
    await pool.query(
      "INSERT INTO prompts (prompt_id, skill_id, prompt_text, rubric_ref, is_followup, source) VALUES ($1,$2,$3,'scoring_guide.md',$4,'kit')",
      [pid, meta.skill_id, text, meta.is_followup]
    );
  }
  for (const ap of AUTHORED_PROMPTS) {
    await pool.query(
      "INSERT INTO prompts (prompt_id, skill_id, prompt_text, rubric_ref, is_followup, source) VALUES ($1,$2,$3,'scoring_guide.md',$4,'authored')",
      [ap.prompt_id, ap.skill_id, ap.prompt_text, ap.is_followup]
    );
  }

  // 5. Resources (60)
  for (const r of csv("resources/free_resources.csv")) {
    const dataUse = ["low", "medium", "high"].includes(r.data_use) ? r.data_use : "low";
    await pool.query(
      "INSERT INTO resources (resource_id, title, skill_id, teaches_up_to_level, type, minutes, language, data_use, cost, source) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'kit')",
      [r.resource_id, r.title, r.skill_id, Number(r.teaches_up_to_level), r.type, Number(r.minutes), r.language, dataUse, r.cost]
    );
  }

  // 6. Learners (120) split into blind `learners` + audit-only `learner_audit_pii`
  type L = {
    learner_id: string;
    first_name: string;
    gender: string;
    college_tier: string;
    marks_percent: number;
    preferred_language: string;
    device: string;
    connectivity: string;
    weekly_hours_available: number;
    target_role: string;
    claimed_skills: string[];
    artefacts: string[];
  };
  const learners = json<L[]>("learners/learners.json");
  for (let i = 0; i < learners.length; i++) {
    const l = learners[i];
    const handle = `CAND-${String(i + 1).padStart(3, "0")}`;
    await pool.query(
      `INSERT INTO learners
        (learner_id, handle, preferred_language, device, connectivity, weekly_hours, target_role, claimed_skills, artefacts, theta, data_origin)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,0.0,'synthetic_seed')`,
      [l.learner_id, handle, l.preferred_language, l.device, l.connectivity, l.weekly_hours_available, l.target_role, l.claimed_skills, l.artefacts]
    );
    await pool.query(
      `INSERT INTO learner_audit_pii (learner_id, first_name, gender, college_tier, marks_percent)
       VALUES ($1,$2,$3,$4,$5)`,
      [l.learner_id, l.first_name, l.gender, l.college_tier, l.marks_percent]
    );
  }

  // 7. Past attempts (1680 rows, NO timestamps -> created_at = NULL)
  for (const r of csv("learners/past_attempts.csv")) {
    await pool.query(
      `INSERT INTO attempts (learner_id, item_id, correct, seconds_taken, scorer_mode, data_origin, created_at)
       VALUES ($1,$2,$3,$4,'synthetic_seed','synthetic_seed',NULL)`,
      [r.learner_id, r.item_id, r.correct === "1" || r.correct?.toLowerCase() === "true", Number(r.seconds_taken) || null]
    );
  }

  // 8. Seed baseline skill_evidence snapshots (capped at Level 2, created_at=NULL honestly since kit has no timestamps)
  await pool.query(`
    INSERT INTO skill_evidence (learner_id, skill_id, level, evidence_type, explanation, data_origin, created_at)
    SELECT
      a.learner_id,
      i.skill_id,
      LEAST(2, CASE WHEN AVG(CASE WHEN a.correct THEN 1.0 ELSE 0.0 END) >= 0.7 THEN 2
                    WHEN AVG(CASE WHEN a.correct THEN 1.0 ELSE 0.0 END) >= 0.35 THEN 1
                    ELSE 0 END) AS level,
      'baseline_seed',
      jsonb_build_object(
        'source', 'past_attempts.csv',
        'accuracy', ROUND(AVG(CASE WHEN a.correct THEN 1.0 ELSE 0.0 END)::numeric, 2),
        'items_count', COUNT(*)::int,
        'note', 'Baseline derived from synthetic past_attempts (no timestamps); recall capped at Level 2.'
      ),
      'synthetic_seed',
      NULL
    FROM attempts a
    JOIN items i ON i.item_id = a.item_id
    WHERE a.data_origin = 'synthetic_seed'
    GROUP BY a.learner_id, i.skill_id
  `);

  // Post-seed assertions
  const { rows: [counts] } = await pool.query(`
    SELECT
      (SELECT count(*)::int FROM skills) AS skills,
      (SELECT count(*)::int FROM (SELECT unnest(prerequisites) FROM skills) p) AS prereq_edges,
      (SELECT count(*)::int FROM roles) AS roles,
      (SELECT count(*)::int FROM items WHERE source='kit') AS kit_items,
      (SELECT count(*)::int FROM items WHERE source='authored') AS authored_items,
      (SELECT count(*)::int FROM prompts) AS prompts,
      (SELECT count(*)::int FROM resources) AS resources,
      (SELECT count(*)::int FROM learners) AS learners,
      (SELECT count(*)::int FROM learner_audit_pii) AS audit_pii,
      (SELECT count(*)::int FROM attempts WHERE data_origin='synthetic_seed') AS seed_attempts
  `);
  const { rows: piiCols } = await pool.query(`
    SELECT column_name FROM information_schema.columns
    WHERE table_name = 'v_blind_learners'
      AND column_name IN ('first_name','gender','college_tier','marks_percent')
  `);
  if (counts.skills !== 32) throw new Error(`Expected 32 skills, got ${counts.skills}`);
  if (counts.prereq_edges !== 19) throw new Error(`Expected 19 prereq edges, got ${counts.prereq_edges}`);
  if (counts.roles !== 8) throw new Error(`Expected 8 roles, got ${counts.roles}`);
  if (counts.kit_items !== 40) throw new Error(`Expected 40 kit items, got ${counts.kit_items}`);
  if (counts.resources !== 60) throw new Error(`Expected 60 resources, got ${counts.resources}`);
  if (counts.learners !== 120) throw new Error(`Expected 120 learners, got ${counts.learners}`);
  if (counts.audit_pii !== 120) throw new Error(`Expected 120 audit_pii, got ${counts.audit_pii}`);
  if (counts.seed_attempts !== 1680) throw new Error(`Expected 1680 seed attempts, got ${counts.seed_attempts}`);
  if (piiCols.length !== 0) throw new Error(`Blind view leaked PII columns: ${JSON.stringify(piiCols)}`);

  console.log("seeded + verified:", counts);
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
