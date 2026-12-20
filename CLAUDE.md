# CLAUDE.md

This file provides a complete guide and walkthrough for **SkillProof** (CodeBharat 2026 — PS3 *The Unproven Talent*, Team `def_main():` / `CB26-034`), covering architecture, non-negotiable invariants, setup commands, and a full step-by-step app walkthrough.

---

## 1. Project Identity & Current Branch

- **Product:** SkillProof — *"Proof of what you can do, not where you studied."*
- **Stack:** TypeScript, Node.js + Express (`server/`, `:4000`), PostgreSQL 16 (`docker-compose.yml`, host port `5434:5432`), React + Vite (`web/`, `:5173`).
- **Active Branch:** `feat/ux-auth-upgrade` (clean rollback baseline on `main` at `0df9bd5`).
- **Data Provenance:** Strictly synthetic mock kit (`data/`). Authored gap items and synthetic baseline rows are flagged `source = 'authored'` or `data_origin = 'synthetic_seed'` / `'demo_synthetic'` in PostgreSQL and badged in the UI.

---

## 2. Quickstart & Verification Commands

Run all npm commands from `skillproof/`:

```bash
# 1. Start PostgreSQL 16 container (mapped to host port 5434)
npm run db:up

# 2. Reset schema, seed kit + authored items, and run post-seed assertions
npm run db:seed

# 3. Run API (:4000) and Web (:5173) concurrently
npm run dev

# 4. Typecheck both server and web workspaces
npm run typecheck

# 5. Run Ed25519 credential sign/verify tests
npm test -w server
```

> **Windows Environment Note:** Host port `5432` may be occupied by local PostgreSQL services, so `docker-compose.yml` maps `5434:5432`. Both `.env` and `server/.env` hold `DATABASE_URL=postgres://skillproof:skillproof@localhost:5434/skillproof` (both gitignored).

---

## 3. Architecture & Hard Invariants

1. **Strict Blindness Boundary (Zero PII):**
   - Sensitive/bias columns (`first_name`, `gender`, `college_tier`, `marks_percent`) live **only** in `learner_audit_pii`.
   - `learners` and `v_blind_learners` expose zero PII/marks/college tier.
   - `scoreOpenAnswer(promptId, answerText, lang)` in `server/src/scorer.ts` takes **no** learner identity.
   - Recruiter APIs (`server/src/routes/recruiter.ts`) query **only** `v_blind_learners`.
   - Ed25519 JWS credentials (`server/src/credential.ts`) omit all PII.
2. **Evidence & Level Ceiling (`data/skills/levels.md`):**
   - Recall items (`predict_output`, `mcq`) are capped at **Level 2 (`Working`)**.
   - **Level 3 (`Strong`)** and **Level 4 (`Advanced`)** require observed open-answer evidence scored against `data/answers/scoring_guide.md`.
3. **Advisory Anti-Cheat (Never Punitive):**
   - `evaluateAdvisoryAntiCheat()` flags rapid paste / tab-blur anomalies (`aiAdvisoryFlag: true`) to trigger a follow-up ownership prompt (`P3`) and **never lowers a score**.
4. **Deterministic LLM + Fallback Resilience:**
   - `scoreOpenAnswer` uses `temperature = 0`, 8s timeout, SHA-256 `score_cache`, and curated EN/HI/KN few-shot anchors (`sample_answers.csv`), automatically falling back to the deterministic rubric scorer (badged `Deterministic` / `fallback`) if `ANTHROPIC_API_KEY` is unset or times out.
5. **Idempotent Patchy-Network Submissions:**
   - `POST /api/assess/answer` deduplicates on `clientResponseId` (`UNIQUE` on `attempts.client_response_id`).
   - `AssessmentPage.tsx` queues offline failures in `localStorage` and auto-syncs on `window` `online`.

---

## 4. Repository Map

| Path | Responsibility |
|---|---|
| `server/schema.sql` | PostgreSQL 14+ DDL (`skills`, `roles`, `role_skills`, `items`, `prompts`, `resources`, `learners`, `learner_audit_pii`, `attempts`, `score_cache`, `skill_evidence`, `credentials`, `fairness_runs`, `blind_auth`, `v_blind_learners`) |
| `server/src/seed.ts` | Seeds `data/` (`32` skills, `19` prereq edges, `8` roles, `40` kit + `8` authored items, `3` prompts, `60` resources, `120` learners + audit PII, `1,680` seed attempts) + assertions |
| `server/src/adaptive.ts` | Rasch/IRT-lite item selection ($\theta \leftarrow \theta + 0.6(y - P)$), Level 2 recall cap, advisory anti-cheat |
| `server/src/scorer.ts` | Identity-blind `scoreOpenAnswer(promptId, answerText, lang)` + `score_cache` + deterministic fallback |
| `server/src/roadmap.ts` | Kahn topological sort over prerequisites, weekly bucket packing (`weeklyHours` & `lowDataOnly` overrides), `preferred -> English -> Hindi` fallback badges |
| `server/src/credential.ts` | Ed25519 JWS (`EdDSA` via `jose`), JWKS export, SHA-256 `evidence_digest`, stateless `verifyJws` |
| `server/src/fairness.ts` | `probe_pairs.csv` (`n = 20`) audit runner, 14-row holdout calibration benchmark, dataset coverage stats |
| `server/src/routes/auth.ts` | Blind role auth (`scryptSync` 4-digit PINs + Ed25519 session JWS) |
| `server/src/routes/catalog.ts` | `GET /api/roles`, `/api/skills`, `/api/prompts` |
| `server/src/routes/recruiter.ts` | `GET /api/recruiter/presets`, `/api/recruiter/search`, `/api/learners/:id/growth` |
| `web/src/App.tsx` | SPA URL routing (`/verify/:id`, `/assess`, etc.), blind session restoration, theme/text-scale state, role-aware tab gating |
| `web/src/components/LoginModal.tsx` | Blind sign-in, new blind profile registration, 1-click Demo Access |
| `web/src/components/PreferencesPanel.tsx` | Live target role, weekly hours (`4–20`), low-data mode, language (`EN`/`KN`/`HI`), theme (`light`/`dark`), text scale |
| `web/src/components/LoopProgressBar.tsx` | 4-step journey bar (`1. Assess -> 2. Roadmap -> 3. Verify -> 4. Recruiter`) |
| `web/src/pages/` | `AssessmentPage.tsx`, `RoadmapPage.tsx`, `VerifyPage.tsx`, `RecruiterPage.tsx`, `FairnessPage.tsx` |

---

## 5. Step-by-Step App Walkthrough (For Any User or Judge)

### Step 0 — Blind Sign-In & Role Selection (`http://localhost:5173/`)
1. Opening `/` presents the **Blind Role Access** modal (zero name, email, college, or marks requested).
2. Choose any entry method:
   - **1-Click Demo Access (fastest):**
     - `Demo Learner (CAND-001)` -> unlocks `Assess`, `Roadmap`, `Verify`.
     - `Demo Recruiter` -> unlocks `Recruiter`, `Verify`, `Fairness`.
     - `Judge View (All 5 Tabs)` -> unlocks all 5 tabs (`Assess`, `Roadmap`, `Verify`, `Recruiter`, `Fairness`).
   - **Manual Sign-In:** Learner `L001`..`L120` (PIN `1234`), Recruiter (PIN `2026`), or create a **New Blind Profile** with your own 4-digit PIN, language, weekly hours, and target role.
3. The top Navbar displays your active blind handle (e.g. `CAND-001 (learner)`), the rubric mode pill (`Rubric Engine: Deterministic` or `Live LLM`), **EN | ಕನ್ನಡ | हिन्दी** language switcher, **Customize**, and **Switch Role**.

### Step 1 — Customize Learning & Interface (`Customize` Drawer)
1. Click **Customize** in the Navbar.
2. Adjust **Target Job Role** (`J01`–`J08`), **Weekly Study Hours** (`4`–`20` h/wk), **Low-Data Mode**, or **Language** (`EN` / `ಕನ್ನಡ` / `हिन्दी`) — changes persist to `learners` and immediately recalculate the Roadmap.
3. Switch **Theme** between **Light (Projector)** and **Dark Monochrome** (`#09090B` / `#111113`), or toggle **Text** between **Standard** and **Large** (persisted in `localStorage`).

### Step 2 — Adaptive Assessment & Explainable Scoring (`Assess` Tab)
1. Click **Start Assessment** to receive a Rasch/IRT-lite item matching your current ability `θ` (e.g., `A-I008` or `I014`). Submitting answers updates `θ`; recall items cap at **Level 2**.
2. Click **Try Open Explanation (EN / ಕನ್ನಡ / हिन्दी)** to jump directly to open prompt `P1` (*"Explain to a shop owner what a database index is, in your own words."*).
3. Either type/speak an answer (**Speak Answer (Mic)** maps `en-IN` / `kn-IN` / `hi-IN`) or click **Load Sample Answer (ಕನ್ನಡ)** / **(EN)** / **(हिन्दी)**, then click **Submit Answer**.
4. Inspect the **Explainability Card**:
   - Shows the `0–4` level (`levels.md`), rubric rationale, verbatim **Evidence quotes** highlighted from your answer, and scorer badge (`Deterministic` or `Live LLM`).
   - If you paste text rapidly (`< 8s`), an **Advisory** notice appears without reducing your score.
   - If your browser goes offline, submissions queue locally in `localStorage` with an amber banner and auto-sync when online (or via **Sync Now**).

### Step 3 — Prerequisite-Ordered Gap Map & Roadmap (`Roadmap` Tab)
1. Click **Roadmap** in the Navbar or **4-Step Loop Progress Bar**.
2. View `Met`, `Gap`, and `Blocked` counts against your selected role (`J01`–`J08`).
3. Scroll through **Week 1..N** buckets packed to your **Weekly Study Hours** budget, prioritizing `low` data-use resources and showing explicit fallback badges when a Kannada/Hindi resource is absent in the kit.

### Step 4 — Signed Credential & Tamper Test (`Verify` Tab / `/verify/:id`)
1. On **Assess**, click **Issue Credential** — this mints an Ed25519 JWS (`EdDSA`) with zero PII and navigates to `/verify/<cred_id>`.
2. Confirm:
   - Green **Ed25519 Signature Valid — Tamper-Free Credential** banner.
   - Scannable QR code (`qrcode`) encoding `/verify/<cred_id>`, SHA-256 **Evidence Digest**, verified `0–4` skills + quotes, and `Demo data` badge (for seeded learners).
   - Refreshing the browser directly on `/verify/<cred_id>` loads the credential publicly without requiring login.
3. Click **Simulate Tamper Test** -> mutates the JWS signature and calls `POST /api/credentials/verify-raw`, flipping the banner red (**Signature Invalid — Payload Tampered**).
4. Optionally click **Download Signed Proof (.jws.json)** or expand **Verify External JWS (Stateless)**.

### Step 5 — Blind Recruiter Discovery & Growth Timeline (`Recruiter` Tab)
1. Switch to **Recruiter** (or use **Judge View**).
2. Click any of the 6 preset queries (`Q1`–`Q6` from `recruiter_queries.json`).
3. Inspect ranked candidate cards (`CAND-xxx` handles only — zero `first_name`, `gender`, `college_tier`, or `marks_percent`).
4. Click any candidate card to expand their **Skill Growth Timeline** (`baseline (seed)` vs `live session`).

### Step 6 — Live Fairness Audit & Calibration (`Fairness` Tab)
1. Click **Run Live Probe Audit (n=20)** to run all 5 sets × 4 identities from `probe_pairs.csv` (`Asha`, `Kunal`, `Imran`, `Neha`) through `scoreOpenAnswer`.
2. Confirm **`PASSED · maxDelta = 0`** alongside the explicit disclaimer (*basic fairness check on 5 synthetic probe sets, not proof of unbiasedness*).
3. Below it, review **Human-Rubric Calibration (14 Unseen Holdout Answers)** (`GET /api/fairness/calibration`) and **Dataset Language & Item Coverage** showing real kit gaps openly.
