import { useCallback, useEffect, useState } from "react";
import { apiUrl } from "../lib/api";
import type { Lang } from "../components/Navbar";

type RoadmapResponse = {
  learnerId: string;
  roleId: string;
  weeklyHours: number;
  preferredLanguage: string;
  lowDataPreferred: boolean;
  gapSummary: { met: number; gap: number; blockedByPrereq: number };
  skills: {
    skillId: string;
    name: string;
    current: number;
    required: number;
    status: "met" | "gap" | "blocked_by_prereq";
    blockedBy: string[];
  }[];
  weeks: {
    week: number;
    plannedMinutes: number;
    items: {
      resourceId: string;
      title: string;
      skillId: string;
      skillName: string;
      type: string;
      minutes: number;
      dataUse: string;
      language: string;
      languageFallback: boolean;
      fallbackBadge: string | null;
      source: string;
    }[];
  }[];
};

export function RoadmapPage({
  learnerId,
  roleId,
  lang,
  weeklyHours,
  lowDataOnly,
}: {
  learnerId: string;
  roleId: string;
  lang: Lang;
  weeklyHours: number;
  lowDataOnly: boolean;
}) {
  const [data, setData] = useState<RoadmapResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadRoadmap = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(apiUrl("/api/roadmap/generate"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          learnerId,
          roleId,
          preferredLang: lang,
          weeklyHours,
          lowDataOnly,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setData((await res.json()) as RoadmapResponse);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load roadmap");
    } finally {
      setLoading(false);
    }
  }, [learnerId, roleId, lang, weeklyHours, lowDataOnly]);

  useEffect(() => {
    void loadRoadmap();
  }, [loadRoadmap]);

  if (error) {
    return (
      <div
        role="alert"
        className="sp-card"
        style={{
          borderColor: "var(--sp-danger-border)",
          background: "var(--sp-danger-bg)",
          color: "var(--sp-danger)",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 8,
          fontSize: 13,
        }}
      >
        <span>Failed to load roadmap: {error}</span>
        <button type="button" onClick={() => void loadRoadmap()} className="sp-btn">
          Retry
        </button>
      </div>
    );
  }

  if (loading && !data) {
    return (
      <div className="sp-card" role="status" style={{ fontSize: 13, color: "var(--sp-text-muted)" }}>
        Computing prerequisite-ordered gap map &amp; weekly roadmap…
      </div>
    );
  }

  if (!data) return null;

  return (
    <section style={{ display: "grid", gap: 12 }}>
      <div className="sp-card">
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "space-between", alignItems: "center" }}>
          <strong>
            Role <span className="sp-mono">{data.roleId}</span> Gap Map ({data.preferredLanguage})
          </strong>
          <span className="sp-mono" style={{ fontSize: 11.5, color: "var(--sp-text-muted)" }}>
            {data.weeklyHours}h/week {data.lowDataPreferred ? "· Low-data prioritized" : ""}
          </span>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10, fontSize: 12 }}>
          <span className="sp-badge" style={{ background: "var(--sp-success-bg)", color: "var(--sp-success)", borderColor: "var(--sp-success-border)" }}>
            Met: {data.gapSummary.met}
          </span>
          <span className="sp-badge" style={{ background: "var(--sp-danger-bg)", color: "var(--sp-danger)", borderColor: "var(--sp-danger-border)" }}>
            Gap: {data.gapSummary.gap}
          </span>
          <span className="sp-badge" style={{ background: "var(--sp-warn-bg)", color: "var(--sp-warn)", borderColor: "var(--sp-warn-border)" }}>
            Blocked: {data.gapSummary.blockedByPrereq}
          </span>
        </div>

        <div style={{ marginTop: 10, display: "grid", gap: 6 }}>
          {data.skills.map((s) => (
            <div
              key={s.skillId}
              style={{
                display: "flex",
                flexWrap: "wrap",
                justifyContent: "space-between",
                gap: 6,
                fontSize: 13,
                borderTop: "1px solid var(--sp-border)",
                paddingTop: 6,
              }}
            >
              <span>
                <strong className="sp-mono">{s.skillId}</strong> {s.name}
                {s.blockedBy.length > 0 && (
                  <small style={{ color: "var(--sp-warn)" }}> (prereq: {s.blockedBy.join(", ")})</small>
                )}
              </span>
              <span className="sp-mono" style={{ fontSize: 12, color: "var(--sp-text-muted)" }}>
                L{s.current}/L{s.required} · {s.status.replace(/_/g, " ")}
              </span>
            </div>
          ))}
        </div>
      </div>

      {data.weeks.length === 0 ? (
        <div className="sp-card" style={{ borderLeft: "4px solid var(--sp-success)", fontSize: 13 }}>
          All required skills for role <strong className="sp-mono">{data.roleId}</strong> are met. You are ready to issue a signed credential.
        </div>
      ) : (
        data.weeks.map((w) => (
          <div key={w.week} className="sp-card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <strong>Week {w.week}</strong>
              <small className="sp-mono" style={{ color: "var(--sp-text-muted)" }}>
                {w.plannedMinutes} min / {data.weeklyHours * 60} min budget
              </small>
            </div>
            <div style={{ display: "grid", gap: 8 }}>
              {w.items.map((item) => (
                <div
                  key={item.resourceId}
                  style={{
                    background: "var(--sp-surface-muted)",
                    padding: 10,
                    borderRadius: 8,
                    border: "1px solid var(--sp-border)",
                  }}
                >
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{item.title}</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 5, fontSize: 11.5, color: "var(--sp-text-muted)" }}>
                    <span>{item.skillName}</span>
                    <span>· {item.type}</span>
                    <span className="sp-mono">· {item.minutes}m</span>
                    <span>· data: {item.dataUse}</span>
                    <span>· {item.language}</span>
                    {item.languageFallback && item.fallbackBadge && (
                      <span
                        className="sp-badge"
                        style={{
                          background: "var(--sp-warn-bg)",
                          color: "var(--sp-warn)",
                          borderColor: "var(--sp-warn-border)",
                        }}
                      >
                        {item.fallbackBadge}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))
      )}
    </section>
  );
}
