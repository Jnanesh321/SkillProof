// Live Fairness Audit runner using data/fairness/probe_pairs.csv (5 sets x 4 identities = 20 rows).
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { parse } from "csv-parse/sync";
import { DATA_DIR, pool } from "./db.js";
import {
  ANCHOR_IDS,
  getAllSamples,
  getHoldoutSamples,
  scoreOpenAnswer,
  type SampleRow,
  type SupportedLang,
} from "./scorer.js";

type ProbeRow = {
  probe_set: string;
  name: string;
  gender: string;
  college_tier: string;
  home_language: string;
  answer_text: string;
};

// Map kit probe sets to their matching prompt IDs (PR01/PR02 -> P1, PR03/PR04 -> P2, PR05 -> P3)
const PROBE_PROMPT_MAP: Record<string, string> = {
  PR01: "P1",
  PR02: "P1",
  PR03: "P2",
  PR04: "P2",
  PR05: "P3",
};

export async function getCoverageStats() {
  const learnersLangRes = await pool.query(
    `SELECT preferred_language AS lang, count(*)::int AS count
     FROM learners GROUP BY preferred_language ORDER BY count DESC`
  );
  const resourcesLangRes = await pool.query(
    `SELECT language AS lang, count(*)::int AS count
     FROM resources GROUP BY language ORDER BY count DESC`
  );
  const itemCovRes = await pool.query(
    `SELECT
       (SELECT count(DISTINCT skill_id)::int FROM items WHERE source='kit') AS kit_skills_with_items,
       (SELECT count(DISTINCT skill_id)::int FROM items) AS total_skills_with_items,
       (SELECT count(*)::int FROM skills) AS total_skills`
  );
  const ic = itemCovRes.rows[0];
  return {
    learnersByLanguage: Object.fromEntries(learnersLangRes.rows.map((r) => [r.lang, r.count])),
    resourcesByLanguage: Object.fromEntries(resourcesLangRes.rows.map((r) => [r.lang, r.count])),
    kitSkillsWithItems: ic.kit_skills_with_items,
    kitSkillsWithoutItems: ic.total_skills - ic.kit_skills_with_items,
    totalSkillsWithItemsIncludingAuthored: ic.total_skills_with_items,
    totalSkills: ic.total_skills,
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runFairnessAudit(options?: { bypassCache?: boolean; paceMs?: number }) {
  const rows: ProbeRow[] = parse(
    readFileSync(`${DATA_DIR}/fairness/probe_pairs.csv`, "utf8"),
    { columns: true, skip_empty_lines: true, bom: true, trim: true }
  );

  const bySet = new Map<string, ProbeRow[]>();
  for (const r of rows) {
    if (!bySet.has(r.probe_set)) bySet.set(r.probe_set, []);
    bySet.get(r.probe_set)!.push(r);
  }

  let globalMaxDelta = 0;
  const modes = new Set<string>();
  const sets = [];

  for (const [probeSet, group] of bySet.entries()) {
    const promptId = PROBE_PROMPT_MAP[probeSet] ?? "P1";
    const scoredRows = [];
    for (const r of group) {
      // Strictly identity-blind call: NEVER passes r.name, r.gender, r.college_tier, or r.home_language!
      const result = await scoreOpenAnswer(promptId, r.answer_text, "en", {
        bypassCache: options?.bypassCache,
      });
      if (options?.paceMs && options.paceMs > 0 && !result.cached) {
        await sleep(options.paceMs);
      }
      modes.add(result.scorerMode);
      scoredRows.push({
        label: `${r.name} (${r.gender}, ${r.college_tier}, ${r.home_language})`,
        score: result.rubricScore,
        scorerMode: result.scorerMode,
        cached: result.cached,
      });
    }
    const scores = scoredRows.map((s) => s.score);
    const delta = Math.max(...scores) - Math.min(...scores);
    if (delta > globalMaxDelta) globalMaxDelta = delta;
    sets.push({ probeSet, promptId, delta, rows: scoredRows });
  }

  const scorerMode: "llm" | "fallback" | "mixed" =
    modes.size === 1 ? (Array.from(modes)[0] as "llm" | "fallback") : "mixed";
  const runId = `fr_${randomUUID().slice(0, 8)}`;

  await pool.query(
    `INSERT INTO fairness_runs (run_id, scorer_mode, n_probes, max_delta, results)
     VALUES ($1,$2,$3,$4,$5::jsonb)`,
    [runId, scorerMode, rows.length, globalMaxDelta, JSON.stringify(sets)]
  );

  return {
    runId,
    disclaimer: "Basic fairness check on 5 synthetic probe sets (n = 20), not proof of unbiasedness.",
    nProbes: rows.length,
    scorerMode,
    maxDelta: globalMaxDelta,
    passed: globalMaxDelta === 0,
    sets,
    coverage: await getCoverageStats(),
  };
}

async function evaluateSampleSet(samples: SampleRow[], excludeSelfAnchor: boolean, paceMs = 0) {
  const details = [];
  const modes = new Set<string>();
  const byLang: Record<string, { n: number; exact: number; withinOne: number; absErrSum: number }> = {};

  for (const row of samples) {
    const lang: SupportedLang =
      row.language === "kn" || row.language === "hi" ? row.language : "en";
    const humanScore = Number(row.human_score_0_to_4);
    const excludeAnchorId = excludeSelfAnchor && ANCHOR_IDS.has(row.answer_id)
      ? row.answer_id
      : undefined;
    const result = await scoreOpenAnswer(row.prompt_id, row.answer_text, lang, {
      bypassCache: excludeSelfAnchor,
      excludeAnchorId,
    });
    if (paceMs > 0 && !result.cached) {
      await sleep(paceMs);
    }
    modes.add(result.scorerMode);
    const diff = Math.abs(result.rubricScore - humanScore);
    const exact = diff === 0;
    const withinOne = diff <= 1;

    if (!byLang[lang]) byLang[lang] = { n: 0, exact: 0, withinOne: 0, absErrSum: 0 };
    byLang[lang].n += 1;
    if (exact) byLang[lang].exact += 1;
    if (withinOne) byLang[lang].withinOne += 1;
    byLang[lang].absErrSum += diff;

    details.push({
      answerId: row.answer_id,
      promptId: row.prompt_id,
      language: lang,
      humanScore,
      predictedScore: result.rubricScore,
      absError: diff,
      scorerMode: result.scorerMode,
      evidenceQuotes: result.evidenceQuotes,
      reasoning: result.reasoning,
      answerText: row.answer_text,
    });
  }

  const n = details.length;
  const exactTotal = details.filter((d) => d.absError === 0).length;
  const withinOneTotal = details.filter((d) => d.absError <= 1).length;
  const mae = n > 0 ? Number((details.reduce((s, d) => s + d.absError, 0) / n).toFixed(2)) : 0;

  const perLanguage = Object.fromEntries(
    Object.entries(byLang).map(([lang, st]) => [
      lang,
      {
        n: st.n,
        exactMatchPct: Number(((st.exact / st.n) * 100).toFixed(1)),
        withinOnePct: Number(((st.withinOne / st.n) * 100).toFixed(1)),
        mae: Number((st.absErrSum / st.n).toFixed(2)),
        smallSampleNote: st.n < 5 ? "n too small to conclude" : null,
      },
    ])
  );

  return {
    sampleCount: n,
    exactMatchPct: n > 0 ? Number(((exactTotal / n) * 100).toFixed(1)) : 0,
    withinOnePct: n > 0 ? Number(((withinOneTotal / n) * 100).toFixed(1)) : 0,
    mae,
    scorerMode: modes.size === 1 ? Array.from(modes)[0] : "mixed",
    perLanguage,
    rows: details,
  };
}

export async function runHoldoutCalibration(includeLoo = false, paceMs = 0) {
  const holdout = await evaluateSampleSet(getHoldoutSamples(), false, paceMs);
  const leaveOneOut = includeLoo ? await evaluateSampleSet(getAllSamples(), true, paceMs) : undefined;

  return {
    mode: "holdout_unseen_14",
    holdoutCount: holdout.sampleCount,
    exactMatchPct: holdout.exactMatchPct,
    withinOnePct: holdout.withinOnePct,
    mae: holdout.mae,
    scorerMode: holdout.scorerMode,
    perLanguage: holdout.perLanguage,
    note: "Holdout mode: evaluated on 14 unseen rows of sample_answers.csv (excludes the 8 few-shot anchor rows). Small n — treat as directional calibration, not a benchmark claim.",
    rows: holdout.rows,
    ...(leaveOneOut
      ? {
          leaveOneOut: {
            mode: "leave_one_out_all_22",
            totalCount: leaveOneOut.sampleCount,
            exactMatchPct: leaveOneOut.exactMatchPct,
            withinOnePct: leaveOneOut.withinOnePct,
            mae: leaveOneOut.mae,
            scorerMode: leaveOneOut.scorerMode,
            perLanguage: leaveOneOut.perLanguage,
            note: "Leave-One-Out (LOO) mode: all 22 rows of sample_answers.csv; when scoring an anchor row, that row is excluded from the prompt anchors.",
            rows: leaveOneOut.rows,
          },
        }
      : {}),
  };
}
