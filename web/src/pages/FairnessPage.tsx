import { useEffect, useState } from "react";
import { apiUrl } from "../lib/api";
import translations from "../i18n/translations.json";
import type { Lang } from "../components/Navbar";

type FairnessReport = {
  runId: string;
  disclaimer: string;
  nProbes: number;
  scorerMode: string;
  maxDelta: number;
  passed: boolean;
  sets: {
    probeSet: string;
    promptId: string;
    delta: number;
    rows: { label: string; score: number; scorerMode?: string }[];
  }[];
};

type Coverage = {
  learnersByLanguage: Record<string, number>;
  resourcesByLanguage: Record<string, number>;
  kitSkillsWithItems: number;
  kitSkillsWithoutItems: number;
  totalSkillsWithItemsIncludingAuthored: number;
  totalSkills: number;
};

type LangCalStat = {
  n: number;
  exactMatchPct: number;
  withinOnePct: number;
  mae: number;
  smallSampleNote?: string | null;
};

type CalibrationReport = {
  holdoutCount: number;
  exactMatchPct: number;
  withinOnePct: number;
  mae: number;
  scorerMode: string;
  perLanguage: Record<string, LangCalStat>;
  note: string;
  leaveOneOut?: {
    totalCount: number;
    exactMatchPct: number;
    withinOnePct: number;
    mae: number;
    scorerMode: string;
    perLanguage: Record<string, LangCalStat>;
    note: string;
  };
};

export function FairnessPage({ lang }: { lang: Lang }) {
  const t = translations[lang];
  const [report, setReport] = useState<FairnessReport | null>(null);
  const [coverage, setCoverage] = useState<Coverage | null>(null);
  const [calibration, setCalibration] = useState<CalibrationReport | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(apiUrl("/api/fairness/latest"))
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d) => {
        if (d.latest) setReport(d.latest);
        if (d.coverage) setCoverage(d.coverage);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load fairness data"));

    fetch(apiUrl("/api/fairness/calibration"))
      .then((r) => (r.ok ? r.json() : null))
      .then((c) => {
        if (c) setCalibration(c);
      })
      .catch(() => {});
  }, []);

  async function runAudit() {
    setRunning(true);
    setError(null);
    try {
      const res = await fetch(apiUrl("/api/fairness/run"), { method: "POST" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setReport(data);
      if (data.coverage) setCoverage(data.coverage);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Fairness run failed");
    } finally {
      setRunning(false);
    }
  }

  return (
    <section style={{ display: "grid", gap: 12 }}>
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
          {error}
        </div>
      )}

      <div
        className="sp-card"
        style={{
          borderLeft: report?.passed ? "4px solid var(--sp-success)" : "4px solid var(--sp-border-strong)",
        }}
      >
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <strong style={{ fontSize: 14 }}>Blind Probe Fairness Audit</strong>
            {report && (
              <span
                className="sp-badge sp-mono"
                style={{
                  fontWeight: 700,
                  background: report.passed ? "var(--sp-success-bg)" : "var(--sp-danger-bg)",
                  color: report.passed ? "var(--sp-success)" : "var(--sp-danger)",
                  borderColor: report.passed ? "var(--sp-success-border)" : "var(--sp-danger-border)",
                }}
              >
                {report.passed ? "PASSED" : "CHECK"} · maxDelta = {report.maxDelta}
              </span>
            )}
          </div>
          <button type="button" onClick={() => void runAudit()} disabled={running} className="sp-btn sp-btn-primary">
            {running ? "Running…" : t.run_audit}
          </button>
        </div>
        <div style={{ fontSize: 11.5, color: "var(--sp-text-muted)", marginTop: 4 }}>
          Identical answers across Asha / Kunal / Imran / Neha (<code className="sp-mono">probe_pairs.csv</code>)
        </div>

        {report && (
          <div style={{ marginTop: 10 }}>
            <div style={{ fontSize: 12, marginBottom: 8 }}>
              <span className="sp-mono">n = {report.nProbes}</span> · mode ={" "}
              <code className="sp-mono">{report.scorerMode}</code>
            </div>

            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                <thead>
                  <tr style={{ background: "var(--sp-surface-muted)", textAlign: "left" }}>
                    <th style={th}>Set</th>
                    <th style={th}>Prompt</th>
                    <th style={th}>Scores (Asha / Kunal / Imran / Neha)</th>
                    <th style={th}>Delta</th>
                  </tr>
                </thead>
                <tbody>
                  {report.sets.map((s) => (
                    <tr key={s.probeSet}>
                      <td style={td}><strong className="sp-mono">{s.probeSet}</strong></td>
                      <td style={td} className="sp-mono">{s.promptId}</td>
                      <td style={td}>{s.rows.map((r) => `${r.label.split(" ")[0]}: ${r.score}`).join(" · ")}</td>
                      <td style={td}><strong className="sp-mono">{s.delta}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div
              style={{
                marginTop: 8,
                fontSize: 11.5,
                color: "var(--sp-text-muted)",
                background: "var(--sp-surface-muted)",
                padding: 8,
                borderRadius: 6,
              }}
            >
              {report.disclaimer}
            </div>
          </div>
        )}
      </div>

      {calibration && (
        <div className="sp-card">
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
            <strong style={{ fontSize: 13.5 }}>
              Human-Rubric Calibration ({calibration.holdoutCount} Unseen Holdout Answers)
            </strong>
            <span style={{ fontSize: 11.5, color: "var(--sp-text-muted)" }}>
              mode: <code className="sp-mono">{calibration.scorerMode}</code>
            </span>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8, fontSize: 12 }}>
            <span className="sp-badge sp-mono">Exact Match: {calibration.exactMatchPct}%</span>
            <span
              className="sp-badge sp-mono"
              style={{
                background: "var(--sp-success-bg)",
                color: "var(--sp-success)",
                borderColor: "var(--sp-success-border)",
              }}
            >
              Within ±1: {calibration.withinOnePct}%
            </span>
            <span className="sp-badge sp-mono">MAE: {calibration.mae}</span>
          </div>
          <div style={{ overflowX: "auto", marginTop: 8 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
              <thead>
                <tr style={{ background: "var(--sp-surface-muted)", textAlign: "left" }}>
                  <th style={th}>Language</th>
                  <th style={th}>n</th>
                  <th style={th}>Exact Match</th>
                  <th style={th}>Within ±1</th>
                  <th style={th}>MAE</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(calibration.perLanguage).map(([code, st]) => (
                  <tr key={code}>
                    <td style={td}>
                      <strong className="sp-mono">{code.toUpperCase()}</strong>
                      {(st.smallSampleNote || st.n < 5) && (
                        <span style={{ marginLeft: 6, fontSize: 11, color: "var(--sp-warn)" }}>
                          ({st.smallSampleNote ?? "n too small to conclude"})
                        </span>
                      )}
                    </td>
                    <td style={td} className="sp-mono">{st.n}</td>
                    <td style={td} className="sp-mono">{st.exactMatchPct}%</td>
                    <td style={td} className="sp-mono">{st.withinOnePct}%</td>
                    <td style={td} className="sp-mono">{st.mae}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ marginTop: 8, fontSize: 11.5, color: "var(--sp-text-muted)" }}>{calibration.note}</div>
        </div>
      )}

      {coverage && (
        <div className="sp-card">
          <strong style={{ fontSize: 13.5 }}>Dataset Language &amp; Item Coverage (Kit Transparency)</strong>
          <div style={{ overflowX: "auto", marginTop: 8 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
              <thead>
                <tr style={{ background: "var(--sp-surface-muted)", textAlign: "left" }}>
                  <th style={th}>Language</th>
                  <th style={th}>Learners</th>
                  <th style={th}>Free Resources</th>
                </tr>
              </thead>
              <tbody>
                {["Kannada", "Hindi", "English", "Telugu", "Marathi"].map((language) => (
                  <tr key={language}>
                    <td style={td}>{language}</td>
                    <td style={td} className="sp-mono">{coverage.learnersByLanguage[language] ?? 0}</td>
                    <td style={td} className="sp-mono">
                      <strong>{coverage.resourcesByLanguage[language] ?? 0}</strong>
                      {(coverage.resourcesByLanguage[language] ?? 0) === 0 && (
                        <span style={{ color: "var(--sp-warn)" }}> (gap)</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ marginTop: 8, fontSize: 11.5, color: "var(--sp-text-muted)" }}>
            Item coverage: {coverage.kitSkillsWithItems}/{coverage.totalSkills} skills in kit ({coverage.kitSkillsWithoutItems} uncovered);{" "}
            {coverage.totalSkillsWithItemsIncludingAuthored}/{coverage.totalSkills} including authored gap items.
          </div>
        </div>
      )}
    </section>
  );
}

const th: React.CSSProperties = {
  padding: "6px 8px",
  borderBottom: "1px solid var(--sp-border)",
  fontWeight: 600,
};
const td: React.CSSProperties = {
  padding: "6px 8px",
  borderBottom: "1px solid var(--sp-border)",
};
