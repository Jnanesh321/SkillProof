import { useCallback, useEffect, useRef, useState } from "react";
import { apiUrl } from "../lib/api";
import translations from "../i18n/translations.json";
import { IconMic } from "../components/Icons";
import type { Lang } from "../components/Navbar";

type NextPayload = {
  kind: "item" | "open_answer";
  theta: number;
  roleId: string;
  followupReason?: string | null;
  item?: {
    item_id: string;
    skill_id: string;
    type: string;
    prompt: string;
    difficulty: number;
    max_level: number;
    source: string;
  };
  prompt?: {
    prompt_id: string;
    skill_id: string;
    prompt_text: string;
    source: string;
  };
};

type AnswerResult = {
  idempotentReplay: boolean;
  skillId: string | null;
  newTheta: number;
  awardedLevel: number;
  maxLevelCap?: number;
  correct: boolean | null;
  scorerMode: string;
  cached?: boolean;
  criterionMet?: string;
  missingForNext?: string;
  reasoning: string;
  evidenceQuotes: string[];
  evidenceCount?: number;
  confidence?: "low" | "normal";
  lowConfidenceLabel?: string | null;
  aiAdvisoryFlag: boolean;
  advisoryReason?: string | null;
  followupPromptId?: string | null;
  source?: string;
};

type IssuedCred = {
  id: string;
  verifyUrl: string;
  evidenceDigest: string;
  dataOrigin: string;
  jws: string;
};

type QueuedSubmission = {
  clientResponseId: string;
  learnerId: string;
  itemId: string | null;
  promptId: string | null;
  answerText: string;
  lang: Lang;
  signals: { dwellMs: number; tabBlurCount: number; pasteCount: number };
  queuedAt: string;
};

const QUEUE_KEY = "sp_offline_queue";

const ROLES = [
  { id: "J01", label: "J01 · Junior Software Developer" },
  { id: "J02", label: "J02 · Web Developer (trainee)" },
  { id: "J03", label: "J03 · Data Analyst (junior)" },
  { id: "J04", label: "J04 · QA Tester" },
  { id: "J05", label: "J05 · IT Support Executive" },
  { id: "J06", label: "J06 · Tech Support Associate" },
  { id: "J07", label: "J07 · Business Analyst (trainee)" },
  { id: "J08", label: "J08 · Backend Trainee" },
];

const SAMPLE_ANSWERS: Record<"en" | "kn" | "hi", string> = {
  en: "Think of the index at the back of a textbook. Without it you read every page to find a topic. With it you jump straight to the page. A database index is the same: a sorted shortcut so searches over lakhs of orders are quick. The cost is a bit more space and slower writes, so we index only what we search often, like customer phone.",
  kn: "ಇಂಡೆಕ್ಸ್ ಎಂದರೆ ಪುಸ್ತಕದ ಹಿಂದಿನ ಪಟ್ಟಿ ಇದ್ದಂತೆ. ಅದರಿಂದ ನಮಗೆ ಬೇಕಾದ ಪುಟ ನೇರವಾಗಿ ಸಿಗುತ್ತದೆ. ಡೇಟಾಬೇಸ್‌ನಲ್ಲಿ ಹುಡುಕಾಟ ವೇಗವಾಗುತ್ತದೆ, ಆದರೆ ಸ್ವಲ್ಪ ಹೆಚ್ಚು ಜಾಗ ಬೇಕಾಗುತ್ತದೆ.",
  hi: "इंडेक्स किताब के पीछे की सूची जैसा होता है। उससे हमें सीधे सही पन्ना मिल जाता है, पूरी किताब नहीं पढ़नी पड़ती। डेटाबेस में भी यही होता है, ढूँढना तेज़ हो जाता है, पर थोड़ी जगह ज़्यादा लगती है।",
};

const SPEECH_LOCALE: Record<Lang, string> = {
  en: "en-IN",
  kn: "kn-IN",
  hi: "hi-IN",
};

type BrowserSpeechRecognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

type SpeechWindow = Window & {
  SpeechRecognition?: new () => BrowserSpeechRecognition;
  webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
};

function readQueue(): QueuedSubmission[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeQueue(q: QueuedSubmission[]) {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
  } catch {
    // ignore storage quota errors
  }
}

export function AssessmentPage({
  learnerId,
  setLearnerId,
  roleId,
  setRoleId,
  lang,
  onLangChange,
  onIssued,
}: {
  learnerId: string;
  setLearnerId: (v: string) => void;
  roleId: string;
  setRoleId: (v: string) => void;
  lang: Lang;
  onLangChange: (l: Lang) => void;
  onIssued: (cred: IssuedCred) => void;
}) {
  const t = translations[lang];
  const [step, setStep] = useState<NextPayload | null>(null);
  const [answer, setAnswer] = useState("");
  const [result, setResult] = useState<AnswerResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [queue, setQueue] = useState<QueuedSubmission[]>(() => readQueue());
  const [syncing, setSyncing] = useState(false);

  const [listening, setListening] = useState(false);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);

  const SpeechCtor =
    typeof window !== "undefined"
      ? (window as SpeechWindow).SpeechRecognition ?? (window as SpeechWindow).webkitSpeechRecognition
      : undefined;
  const speechSupported = Boolean(SpeechCtor);

  const startTimeRef = useRef<number>(Date.now());
  const blurCountRef = useRef<number>(0);
  const pasteCountRef = useRef<number>(0);

  useEffect(() => {
    const onBlur = () => {
      blurCountRef.current += 1;
    };
    window.addEventListener("blur", onBlur);
    return () => window.removeEventListener("blur", onBlur);
  }, []);

  const syncQueue = useCallback(async () => {
    const current = readQueue();
    if (current.length === 0) return;
    setSyncing(true);
    const remaining: QueuedSubmission[] = [];
    let lastResult: AnswerResult | null = null;
    for (const item of current) {
      try {
        const res = await fetch(apiUrl("/api/assess/answer"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            clientResponseId: item.clientResponseId,
            learnerId: item.learnerId,
            itemId: item.itemId,
            promptId: item.promptId,
            answerText: item.answerText,
            lang: item.lang,
            signals: item.signals,
          }),
        });
        if (!res.ok) {
          remaining.push(item);
          continue;
        }
        lastResult = (await res.json()) as AnswerResult;
      } catch {
        remaining.push(item);
      }
    }
    writeQueue(remaining);
    setQueue(remaining);
    if (lastResult && remaining.length === 0) {
      setResult(lastResult);
    }
    setSyncing(false);
  }, []);

  useEffect(() => {
    const onOnline = () => {
      void syncQueue();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [syncQueue]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  function resetSignals() {
    startTimeRef.current = Date.now();
    blurCountRef.current = 0;
    pasteCountRef.current = 0;
  }

  function toggleVoice() {
    if (!SpeechCtor) return;
    setSpeechError(null);
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    try {
      const rec = new SpeechCtor();
      rec.lang = SPEECH_LOCALE[lang];
      rec.continuous = true;
      rec.interimResults = true;
      const baseText = answer ? `${answer.trim()} ` : "";
      rec.onresult = (ev) => {
        let transcript = "";
        for (let i = 0; i < ev.results.length; i++) {
          transcript += ev.results[i][0]?.transcript ?? "";
        }
        setAnswer(baseText + transcript.trim());
      };
      rec.onerror = (ev) => {
        setSpeechError(ev.error ? `Mic error: ${ev.error}` : "Voice recognition error.");
        setListening(false);
      };
      rec.onend = () => setListening(false);
      recognitionRef.current = rec;
      rec.start();
      setListening(true);
    } catch {
      setSpeechError("Could not start microphone.");
      setListening(false);
    }
  }

  async function loadNext(forceOpenPromptId?: string) {
    setLoading(true);
    setError(null);
    setResult(null);
    setAnswer("");
    setSpeechError(null);
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
    }
    try {
      const res = await fetch(apiUrl("/api/assess/start"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          learnerId,
          roleId,
          preferredLang: lang,
          ...(forceOpenPromptId ? { forceOpenPromptId } : {}),
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setStep((await res.json()) as NextPayload);
      resetSignals();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load next item");
    } finally {
      setLoading(false);
    }
  }

  async function submitAnswer() {
    if (!step) return;
    setLoading(true);
    setError(null);
    const clientResponseId =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random()}`;
    const payload: QueuedSubmission = {
      clientResponseId,
      learnerId,
      itemId: step.kind === "item" ? step.item?.item_id ?? null : null,
      promptId: step.kind === "open_answer" ? step.prompt?.prompt_id ?? null : null,
      answerText: answer,
      lang,
      signals: {
        dwellMs: Date.now() - startTimeRef.current,
        tabBlurCount: blurCountRef.current,
        pasteCount: pasteCountRef.current,
      },
      queuedAt: new Date().toISOString(),
    };

    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        throw new TypeError("Offline");
      }
      const res = await fetch(apiUrl("/api/assess/answer"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientResponseId: payload.clientResponseId,
          learnerId: payload.learnerId,
          itemId: payload.itemId,
          promptId: payload.promptId,
          answerText: payload.answerText,
          lang: payload.lang,
          signals: payload.signals,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setResult((await res.json()) as AnswerResult);
    } catch (e) {
      if ((typeof navigator !== "undefined" && !navigator.onLine) || e instanceof TypeError) {
        const nextQueue = [...readQueue(), payload];
        writeQueue(nextQueue);
        setQueue(nextQueue);
      } else {
        setError(e instanceof Error ? e.message : "Submit failed");
      }
    } finally {
      setLoading(false);
    }
  }

  async function issueCredential() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(apiUrl("/api/credentials/issue"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ learnerId, roleId }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const cred = (await res.json()) as IssuedCred;
      onIssued(cred);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Issue failed");
    } finally {
      setLoading(false);
    }
  }

  function loadSample(sampleLang: Lang) {
    onLangChange(sampleLang);
    setAnswer(SAMPLE_ANSWERS[sampleLang]);
  }

  return (
    <section style={{ display: "grid", gap: 12 }}>
      {queue.length > 0 && (
        <div
          className="sp-card"
          style={{
            borderColor: "var(--sp-warn-border)",
            background: "var(--sp-warn-bg)",
            color: "var(--sp-warn)",
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 8,
            fontSize: 12.5,
          }}
        >
          <span>
            Offline — {queue.length} answer{queue.length === 1 ? "" : "s"} queued locally. Will auto-sync when online.
          </span>
          <button
            type="button"
            onClick={() => void syncQueue()}
            disabled={syncing}
            className="sp-btn"
            style={{ borderColor: "var(--sp-warn-border)", color: "var(--sp-warn)" }}
          >
            {syncing ? "Syncing…" : "Sync Now"}
          </button>
        </div>
      )}

      <div className="sp-card">
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <label htmlFor="learner-id-input" style={{ fontSize: 12, fontWeight: 600 }}>
            Learner:{" "}
            <input
              id="learner-id-input"
              name="learnerId"
              className="sp-mono"
              value={learnerId}
              onChange={(e) => setLearnerId(e.target.value.trim() || "L001")}
              style={{ width: 74, padding: "5px 7px", fontSize: 13 }}
            />
          </label>
          <select
            id="target-role-select"
            name="roleId"
            aria-label="Target role"
            value={roleId}
            onChange={(e) => setRoleId(e.target.value)}
            style={{ width: "100%", padding: "7px 8px", fontSize: 13 }}
          >
            {ROLES.map((r) => (
              <option key={r.id} value={r.id}>{r.label}</option>
            ))}
          </select>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
          <button type="button" onClick={() => void loadNext()} disabled={loading} className="sp-btn sp-btn-primary">
            {step ? t.next_item : t.start_assessment}
          </button>
          <button type="button" onClick={() => void loadNext("P1")} disabled={loading} className="sp-btn sp-btn-accent">
            {t.try_open}
          </button>
          <button type="button" onClick={() => void issueCredential()} disabled={loading} className="sp-btn">
            {t.issue_credential}
          </button>
        </div>

        {step && (
          <div style={{ marginTop: 8, fontSize: 11.5, color: "var(--sp-text-muted)" }}>
            Adaptive <span className="sp-mono">θ = {step.theta.toFixed(2)}</span> · Recall items cap at Level 2; open explanations unlock Level 3–4.
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="sp-card"
          style={{
            borderColor: "var(--sp-danger-border)",
            background: "var(--sp-danger-bg)",
            color: "var(--sp-danger)",
            fontSize: 13,
          }}
        >
          Error: {error}
        </div>
      )}

      {step && (
        <div className="sp-card">
          <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
            <span style={{ fontWeight: 600, fontSize: 13 }}>
              {step.kind === "item" ? (
                <>
                  <span className="sp-mono">{step.item?.item_id}</span> ·{" "}
                  <span className="sp-mono">{step.item?.skill_id}</span> ({step.item?.type},{" "}
                  <span className="sp-mono">b={step.item?.difficulty}</span>)
                </>
              ) : (
                <>
                  <span className="sp-mono">{step.prompt?.prompt_id}</span> · Open Explanation (
                  <span className="sp-mono">{step.prompt?.skill_id}</span>)
                </>
              )}
            </span>
            <span className="sp-badge sp-mono">
              source: {step.kind === "item" ? step.item?.source : step.prompt?.source}
            </span>
          </div>

          <pre
            className={step.kind === "item" && step.item?.type === "predict_output" ? "sp-mono" : undefined}
            style={{
              whiteSpace: "pre-wrap",
              background: "var(--sp-surface-muted)",
              padding: 10,
              borderRadius: 8,
              border: "1px solid var(--sp-border)",
              fontSize: 13.5,
              margin: "0 0 10px 0",
              overflowX: "auto",
            }}
          >
            {step.kind === "item" ? step.item?.prompt : step.prompt?.prompt_text}
          </pre>

          {step.kind === "open_answer" && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8, alignItems: "center" }}>
              <button type="button" onClick={() => loadSample("en")} className="sp-btn" style={{ padding: "3px 8px", fontSize: 11 }}>
                {t.load_sample_en}
              </button>
              <button type="button" onClick={() => loadSample("kn")} className="sp-btn" style={{ padding: "3px 8px", fontSize: 11 }}>
                {t.load_sample_kn}
              </button>
              <button type="button" onClick={() => loadSample("hi")} className="sp-btn" style={{ padding: "3px 8px", fontSize: 11 }}>
                {t.load_sample_hi}
              </button>
              <button
                type="button"
                onClick={toggleVoice}
                disabled={!speechSupported}
                title={
                  speechSupported
                    ? `Voice input (${SPEECH_LOCALE[lang]})`
                    : "SpeechRecognition is not supported in this browser (try Chrome or Edge)."
                }
                className={`sp-btn ${listening ? "" : "sp-btn-accent"}`}
                style={{
                  padding: "3px 9px",
                  fontSize: 11,
                  borderColor: listening ? "var(--sp-danger-border)" : undefined,
                  background: listening ? "var(--sp-danger-bg)" : undefined,
                  color: listening ? "var(--sp-danger)" : undefined,
                }}
              >
                <IconMic size={12} />
                {listening ? `Stop Mic (${SPEECH_LOCALE[lang]})` : "Speak Answer (Mic)"}
              </button>
            </div>
          )}

          {speechError && (
            <div style={{ fontSize: 11.5, color: "var(--sp-danger)", marginBottom: 6 }}>{speechError}</div>
          )}

          <textarea
            id="assessment-answer-input"
            name="answerText"
            aria-label="Assessment answer"
            rows={step.kind === "open_answer" ? 4 : 2}
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            onPaste={() => { pasteCountRef.current += 1; }}
            placeholder={
              step.kind === "open_answer"
                ? "Explain in your own words (English / ಕನ್ನಡ / हिन्दी)…"
                : "Type your answer…"
            }
            style={{ width: "100%", padding: 9, fontSize: 14 }}
          />
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 6, marginTop: 8 }}>
            <small className="sp-mono" style={{ color: "var(--sp-text-muted)", fontSize: 11 }}>
              signals: blurs={blurCountRef.current}, pastes={pasteCountRef.current} (advisory only)
            </small>
            <button
              type="button"
              onClick={() => void submitAnswer()}
              disabled={loading || !answer.trim()}
              className="sp-btn sp-btn-primary"
            >
              {loading ? t.scoring : t.submit_answer}
            </button>
          </div>
        </div>
      )}

      {result && (
        <div
          className="sp-card"
          style={{
            borderColor: "var(--sp-accent-border)",
            borderLeft: "4px solid var(--sp-accent)",
            background: "var(--sp-accent-bg)",
          }}
        >
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginBottom: 8 }}>
            <strong
              style={{
                fontSize: 15,
                color: "var(--sp-text)",
                background: "var(--sp-surface)",
                border: "1px solid var(--sp-accent-border)",
                padding: "3px 10px",
                borderRadius: 6,
              }}
            >
              {t.levels[String(result.awardedLevel) as "0" | "1" | "2" | "3" | "4"]}
            </strong>
            <span className="sp-badge sp-mono">
              scorer: {result.scorerMode === "llm" ? "Live LLM" : result.scorerMode === "fallback" ? "Deterministic" : "Exact"}
              {result.cached ? " (cached)" : ""}
            </span>
            {result.maxLevelCap === 2 && <span className="sp-badge">capped at L2 (recall)</span>}
            {result.confidence === "low" && (
              <span
                className="sp-badge"
                style={{
                  background: "var(--sp-warn-bg)",
                  color: "var(--sp-warn)",
                  borderColor: "var(--sp-warn-border)",
                }}
              >
                {result.lowConfidenceLabel ?? "Low confidence: 1 question"}
              </span>
            )}
            {result.idempotentReplay && <span className="sp-badge">idempotent replay</span>}
          </div>
          <p style={{ margin: "4px 0", fontSize: 13.5, lineHeight: 1.5 }}>{result.reasoning}</p>
          {result.evidenceQuotes?.length > 0 && (
            <div style={{ fontSize: 13, marginTop: 10, paddingLeft: 10, borderLeft: "3px solid var(--sp-accent)" }}>
              <strong>Evidence quotes:</strong>
              <ul style={{ margin: "4px 0 0 18px", padding: 0, fontWeight: 500, lineHeight: 1.5 }}>
                {result.evidenceQuotes.map((q, i) => (
                  <li key={i}>“{q}”</li>
                ))}
              </ul>
            </div>
          )}
          {result.aiAdvisoryFlag && (
            <div
              style={{
                marginTop: 8,
                padding: 8,
                borderRadius: 6,
                background: "var(--sp-warn-bg)",
                border: "1px solid var(--sp-warn-border)",
                fontSize: 12,
                color: "var(--sp-warn)",
              }}
            >
              Advisory: {result.advisoryReason} (Never lowers your score.)
            </div>
          )}
        </div>
      )}
    </section>
  );
}
