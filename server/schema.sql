-- SkillProof PostgreSQL 14+ Schema (idempotent reset for dev/seed)
DROP VIEW IF EXISTS v_blind_learners;
DROP TABLE IF EXISTS blind_auth, fairness_runs, score_cache, credentials, skill_evidence,
  attempts, learner_audit_pii, learners, prompts, resources, role_skills,
  roles, items, skills CASCADE;

CREATE TABLE skills (
  skill_id       TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  category       TEXT,
  prerequisites  TEXT[] NOT NULL DEFAULT '{}',
  aliases        TEXT,
  source         TEXT NOT NULL DEFAULT 'kit' CHECK (source IN ('kit','authored'))
);

CREATE TABLE roles (
  role_id  TEXT PRIMARY KEY,
  title    TEXT NOT NULL,
  jd_text  TEXT NOT NULL,
  source   TEXT NOT NULL DEFAULT 'kit' CHECK (source IN ('kit','authored'))
);

CREATE TABLE role_skills (
  role_id    TEXT NOT NULL REFERENCES roles(role_id) ON DELETE CASCADE,
  skill_id   TEXT NOT NULL REFERENCES skills(skill_id) ON DELETE CASCADE,
  min_level  INT  NOT NULL CHECK (min_level BETWEEN 0 AND 4),
  PRIMARY KEY (role_id, skill_id)
);

CREATE TABLE items (
  item_id     TEXT PRIMARY KEY,
  skill_id    TEXT NOT NULL REFERENCES skills(skill_id),
  type        TEXT NOT NULL CHECK (type IN ('predict_output','mcq','open_answer')),
  prompt      TEXT NOT NULL,
  answer_key  TEXT,
  difficulty  REAL NOT NULL CHECK (difficulty BETWEEN -4.0 AND 4.0),
  max_level   INT  NOT NULL DEFAULT 2 CHECK (max_level BETWEEN 0 AND 4),
  source      TEXT NOT NULL DEFAULT 'kit' CHECK (source IN ('kit','authored'))
);

CREATE TABLE prompts (
  prompt_id    TEXT PRIMARY KEY,
  skill_id     TEXT REFERENCES skills(skill_id),
  prompt_text  TEXT NOT NULL,
  rubric_ref   TEXT NOT NULL DEFAULT 'scoring_guide.md',
  is_followup  BOOLEAN NOT NULL DEFAULT FALSE,
  source       TEXT NOT NULL DEFAULT 'kit' CHECK (source IN ('kit','authored'))
);

CREATE TABLE resources (
  resource_id          TEXT PRIMARY KEY,
  title                TEXT NOT NULL,
  skill_id             TEXT NOT NULL REFERENCES skills(skill_id),
  teaches_up_to_level  INT  NOT NULL CHECK (teaches_up_to_level BETWEEN 1 AND 4),
  type                 TEXT,
  minutes              INT  NOT NULL CHECK (minutes > 0),
  language             TEXT NOT NULL,
  data_use             TEXT NOT NULL CHECK (data_use IN ('low','medium','high')),
  cost                 TEXT NOT NULL DEFAULT 'free',
  source               TEXT NOT NULL DEFAULT 'kit' CHECK (source IN ('kit','authored'))
);

-- Blind learner profile: ZERO name, gender, college_tier, or marks_percent
CREATE TABLE learners (
  learner_id          TEXT PRIMARY KEY,
  handle              TEXT NOT NULL UNIQUE,
  preferred_language  TEXT NOT NULL DEFAULT 'en',
  device              TEXT,
  connectivity        TEXT,
  weekly_hours        INT  NOT NULL DEFAULT 6 CHECK (weekly_hours > 0),
  target_role         TEXT REFERENCES roles(role_id),
  claimed_skills      TEXT[] NOT NULL DEFAULT '{}',
  artefacts           TEXT[] NOT NULL DEFAULT '{}',
  theta               REAL NOT NULL DEFAULT 0.0 CHECK (theta BETWEEN -3.0 AND 3.0),
  data_origin         TEXT NOT NULL DEFAULT 'synthetic_seed'
                      CHECK (data_origin IN ('synthetic_seed','live_session'))
);

-- Audit-only table: NEVER queried by scorer or recruiter APIs
CREATE TABLE learner_audit_pii (
  learner_id     TEXT PRIMARY KEY REFERENCES learners(learner_id) ON DELETE CASCADE,
  first_name     TEXT,
  gender         TEXT,
  college_tier   TEXT,
  marks_percent  REAL
);

CREATE TABLE attempts (
  id                  SERIAL PRIMARY KEY,
  client_response_id  TEXT UNIQUE,
  learner_id          TEXT NOT NULL REFERENCES learners(learner_id) ON DELETE CASCADE,
  item_id             TEXT REFERENCES items(item_id),
  prompt_id           TEXT REFERENCES prompts(prompt_id),
  correct             BOOLEAN,
  answer_text         TEXT,
  lang                TEXT,
  seconds_taken       INT,
  dwell_ms            INT,
  tab_blur_count      INT NOT NULL DEFAULT 0,
  paste_count         INT NOT NULL DEFAULT 0,
  ai_advisory_flag    BOOLEAN NOT NULL DEFAULT FALSE,
  rubric_score        INT CHECK (rubric_score BETWEEN 0 AND 4),
  rubric_reasoning    TEXT,
  evidence_quotes     JSONB,
  scorer_mode         TEXT CHECK (scorer_mode IN ('exact','llm','fallback','synthetic_seed')),
  data_origin         TEXT NOT NULL DEFAULT 'live_session'
                      CHECK (data_origin IN ('synthetic_seed','live_session')),
  created_at          TIMESTAMPTZ,
  CONSTRAINT chk_attempt_target CHECK (item_id IS NOT NULL OR prompt_id IS NOT NULL)
);
CREATE INDEX idx_attempts_learner ON attempts(learner_id);

CREATE TABLE score_cache (
  cache_key        TEXT PRIMARY KEY,
  prompt_id        TEXT NOT NULL REFERENCES prompts(prompt_id),
  lang             TEXT NOT NULL,
  rubric_score     INT  NOT NULL CHECK (rubric_score BETWEEN 0 AND 4),
  reasoning        TEXT NOT NULL,
  evidence_quotes  JSONB NOT NULL,
  criterion_met    TEXT,
  missing_for_next TEXT,
  scorer_mode      TEXT NOT NULL CHECK (scorer_mode IN ('llm','fallback')),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE skill_evidence (
  id             SERIAL PRIMARY KEY,
  learner_id     TEXT NOT NULL REFERENCES learners(learner_id) ON DELETE CASCADE,
  skill_id       TEXT NOT NULL REFERENCES skills(skill_id),
  level          INT  NOT NULL CHECK (level BETWEEN 0 AND 4),
  evidence_type  TEXT NOT NULL CHECK (evidence_type IN ('recall','open_answer','baseline_seed')),
  explanation    JSONB NOT NULL,
  data_origin    TEXT NOT NULL DEFAULT 'live_session'
                 CHECK (data_origin IN ('synthetic_seed','live_session')),
  created_at     TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX idx_skill_evidence_learner_skill ON skill_evidence(learner_id, skill_id);

CREATE TABLE credentials (
  id               TEXT PRIMARY KEY,
  learner_id       TEXT NOT NULL REFERENCES learners(learner_id) ON DELETE CASCADE,
  role_id          TEXT REFERENCES roles(role_id),
  jws              TEXT NOT NULL,
  payload          JSONB NOT NULL,
  evidence_digest  TEXT NOT NULL,
  data_origin      TEXT NOT NULL DEFAULT 'live_session'
                   CHECK (data_origin IN ('demo_synthetic','live_session')),
  issued_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE fairness_runs (
  run_id      TEXT PRIMARY KEY,
  scorer_mode TEXT NOT NULL CHECK (scorer_mode IN ('llm','fallback','mixed')),
  n_probes    INT  NOT NULL,
  max_delta   INT  NOT NULL,
  results     JSONB NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Blind auth credentials (ZERO PII: scrypt-hashed 4-digit PIN + opaque handle)
CREATE TABLE blind_auth (
  auth_id     TEXT PRIMARY KEY,
  role        TEXT NOT NULL CHECK (role IN ('learner','recruiter','judge')),
  learner_id  TEXT REFERENCES learners(learner_id) ON DELETE CASCADE,
  handle      TEXT NOT NULL UNIQUE,
  pin_hash    TEXT NOT NULL,
  pin_salt    TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE VIEW v_blind_learners AS
SELECT
  l.learner_id,
  l.handle,
  l.preferred_language,
  l.device,
  l.connectivity,
  l.weekly_hours,
  l.target_role,
  l.theta,
  l.data_origin,
  COALESCE(
    (SELECT jsonb_object_agg(se.skill_id, se.level)
     FROM (
       SELECT DISTINCT ON (skill_id) skill_id, level
       FROM skill_evidence
       WHERE learner_id = l.learner_id
       ORDER BY skill_id, created_at DESC NULLS LAST, id DESC
     ) se),
    '{}'::jsonb
  ) AS verified_levels
FROM learners l;
