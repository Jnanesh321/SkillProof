import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse } from "csv-parse/sync";
import { DATA_DIR } from "../src/db.js";
import { buildAnthropicRequest, buildGeminiRequest, findInvalidQuotes } from "../src/scorer.js";

type ProbeRow = {
  probe_set: string;
  name: string;
  gender: string;
  college_tier: string;
  home_language: string;
  answer_text: string;
};

const rows: ProbeRow[] = parse(
  readFileSync(`${DATA_DIR}/fairness/probe_pairs.csv`, "utf8"),
  { columns: true, skip_empty_lines: true, bom: true, trim: true }
);

const probe = rows[0]; // Asha, F, Tier 3, Kannada
const reqAnthropic = buildAnthropicRequest("P1", "Explain what a database index is.", probe.answer_text, "en");
const reqGemini = buildGeminiRequest("P1", "Explain what a database index is.", probe.answer_text, "en");

// 1. Assert temperature === 0 on both providers
assert.equal(reqAnthropic.temperature, 0, "Anthropic LLM temperature must be 0");
assert.equal(reqGemini.generationConfig.temperature, 0, "Gemini LLM temperature must be 0");

// 2. Assert zero identity / bias strings appear in the serialized LLM payloads
const forbidden = [
  probe.name,          // "Asha"
  "Kunal",
  "Imran",
  "Neha",
  probe.college_tier,  // "Tier 3"
  "Tier 1",
  "Tier 2",
  "marks_percent",
  "college_tier",
  "home_language",
];
for (const [label, payload] of [
  ["Anthropic", JSON.stringify(reqAnthropic)],
  ["Gemini", JSON.stringify(reqGemini)],
] as const) {
  for (const term of forbidden) {
    assert.equal(
      payload.toLowerCase().includes(term.toLowerCase()),
      false,
      `${label} serialized LLM request leaked identity term: ${term}`
    );
  }
}

// Also verify standalone gender / home_language fields aren't injected via user prompt
const userContent = reqGemini.contents[0].parts[0].text;
assert.equal(userContent.includes(`"gender"`), false, "User prompt must not contain gender field");
assert.equal(userContent.includes(probe.home_language), false, "User prompt must not leak probe home_language");

// 3. Verify verbatim quote validator rejects paraphrased/hallucinated quotes
const bad = findInvalidQuotes(["databases run super fast"], probe.answer_text);
assert.equal(bad.length, 1, "Non-verbatim quote must be rejected");
const ok = findInvalidQuotes(["sorted shortcut so searches over lakhs of orders are quick"], probe.answer_text);
assert.equal(ok.length, 0, "Verbatim substring quote must pass");

console.log("blindness & scorer invariant tests passed");
