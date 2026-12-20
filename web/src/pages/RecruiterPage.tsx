import { useCallback, useEffect, useRef, useState } from "react";
import { apiUrl } from "../lib/api";

type Preset = {
  query_id: string;
  need: string;
  filter: { roleId: string; skills: string[]; lang?: string } | null;
};

type Candidate = {
  learnerId: string;
  handle: string;
  preferredLanguage: string;
  targetRole: string;
  weeklyHours: number;
  theta: number;
  verifiedLevels: Record<string, number>;
  matchScore: number;
  dataOrigin: string;
};

type GrowthData = {
  learnerId: string;
  handle: string;
  targetRole: string;
  note: string;
  summary: { stage: string; dataOrigin: string; avgLevel: number | null; count: number }[];
  timeline: {
    skill_id: string;
    skill_name: string;
    level: number;
    evidence_type: string;
    data_origin: string;
    created_at: string | null;
  }[];
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong";
}

function formatTimelineDate(value: string | null, dataOrigin: string): string {
  if (!value) return dataOrigin === "synthetic_seed" ? "baseline (seed)" : "live session";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "live session" : parsed.toLocaleDateString();
}

export function RecruiterPage() {
  const [presets, setPresets] = useState<Preset[]>([]);
  const [activePreset, setActivePreset] = useState<string>("");
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [selectedGrowth, setSelectedGrowth] = useState<GrowthData | null>(null);
  const [presetsLoading, setPresetsLoading] = useState(true);
  const [presetError, setPresetError] = useState<string | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [growthLoadingId, setGrowthLoadingId] = useState<string | null>(null);
  const [growthError, setGrowthError] = useState<string | null>(null);
  const searchRequestId = useRef(0);
  const growthRequestId = useRef(0);

  const runSearch = useCallback(async (preset?: Preset) => {
    const requestId = ++searchRequestId.current;
    growthRequestId.current += 1;
    setSearchLoading(true);
    setSearchError(null);
    setSelectedGrowth(null);
    setGrowthError(null);
    setGrowthLoadingId(null);

    const params = new URLSearchParams();
    if (preset?.filter?.roleId) params.set("roleId", preset.filter.roleId);
    if (preset?.filter?.lang) params.set("lang", preset.filter.lang);
    if (preset?.filter?.skills?.length) params.set("skills", preset.filter.skills.join(","));
    params.set("limit", "10");

    try {
      const res = await fetch(apiUrl(`/api/recruiter/search?${params.toString()}`));
      if (!res.ok) throw new Error(`Search failed (HTTP ${res.status})`);
      const data = (await res.json()) as { candidates?: unknown };
      if (!Array.isArray(data.candidates)) throw new Error("Search response is invalid");
      if (requestId === searchRequestId.current) {
        setCandidates(data.candidates as Candidate[]);
      }
    } catch (error) {
      if (requestId === searchRequestId.current) {
        setCandidates([]);
        setSearchError(errorMessage(error));
      }
    } finally {
      if (requestId === searchRequestId.current) {
        setSearchLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    async function loadPresets() {
      setPresetsLoading(true);
      setPresetError(null);
      try {
        const res = await fetch(apiUrl("/api/recruiter/presets"), { signal: controller.signal });
        if (!res.ok) throw new Error(`Could not load recruiter presets (HTTP ${res.status})`);
        const data = (await res.json()) as { presets?: unknown };
        if (!Array.isArray(data.presets)) throw new Error("Recruiter presets response is invalid");
        if (!active) return;
        const list = data.presets as Preset[];
        setPresets(list);
        if (list[0]) {
          setActivePreset(list[0].query_id);
          void runSearch(list[0]);
        }
      } catch (error) {
        if (!active || controller.signal.aborted) return;
        setPresetError(errorMessage(error));
      } finally {
        if (active) setPresetsLoading(false);
      }
    }

    void loadPresets();
    return () => {
      active = false;
      controller.abort();
    };
  }, [runSearch]);

  async function loadGrowth(learnerId: string) {
    const requestId = ++growthRequestId.current;
    if (selectedGrowth?.learnerId === learnerId) {
      setSelectedGrowth(null);
      setGrowthError(null);
      return;
    }
    setGrowthLoadingId(learnerId);
    setGrowthError(null);
    setSelectedGrowth(null);
    try {
      const res = await fetch(apiUrl(`/api/learners/${encodeURIComponent(learnerId)}/growth`));
      if (!res.ok) throw new Error(`Could not load growth timeline (HTTP ${res.status})`);
      const data = (await res.json()) as GrowthData;
      if (!Array.isArray(data.summary) || !Array.isArray(data.timeline)) {
        throw new Error("Growth response is invalid");
      }
      if (requestId === growthRequestId.current) setSelectedGrowth(data);
    } catch (error) {
      if (requestId === growthRequestId.current) setGrowthError(errorMessage(error));
    } finally {
      if (requestId === growthRequestId.current) setGrowthLoadingId(null);
    }
  }

  return (
    <section style={{ display: "grid", gap: 12 }}>
      <div className="sp-card">
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 6, marginBottom: 10 }}>
          <strong style={{ fontSize: 14 }}>Blind Recruiter Discovery</strong>
          <span
            className="sp-badge"
            style={{
              background: "var(--sp-success-bg)",
              color: "var(--sp-success)",
              borderColor: "var(--sp-success-border)",
            }}
          >
            0 PII · No college / marks / gender
          </span>
        </div>

        {presetsLoading && (
          <div role="status" style={{ fontSize: 12, color: "var(--sp-text-muted)" }}>
            Loading recruiter presets…
          </div>
        )}
        {presetError && (
          <div
            role="alert"
            style={{
              fontSize: 12,
              color: "var(--sp-danger)",
              background: "var(--sp-danger-bg)",
              border: "1px solid var(--sp-danger-border)",
              borderRadius: 8,
              padding: "8px 10px",
            }}
          >
            {presetError}
          </div>
        )}
        {!presetsLoading && !presetError && presets.length === 0 && (
          <div style={{ fontSize: 12, color: "var(--sp-text-muted)" }}>No recruiter presets available.</div>
        )}

        <div style={{ display: "grid", gap: 6 }}>
          {presets.map((p) => (
            <button
              key={p.query_id}
              type="button"
              disabled={presetsLoading}
              onClick={() => {
                setActivePreset(p.query_id);
                void runSearch(p);
              }}
              className={`sp-btn ${activePreset === p.query_id ? "sp-btn-primary" : ""}`}
              style={{
                textAlign: "left",
                justifyContent: "flex-start",
                fontWeight: 400,
                padding: "8px 10px",
              }}
            >
              <strong className="sp-mono">{p.query_id}:</strong> {p.need}
            </button>
          ))}
        </div>
      </div>

      <div className="sp-card">
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
          {searchLoading ? "Searching blind view…" : `Top ${candidates.length} Blind Matches`}
        </div>
        {searchError && (
          <div
            role="alert"
            style={{
              fontSize: 12,
              color: "var(--sp-danger)",
              background: "var(--sp-danger-bg)",
              border: "1px solid var(--sp-danger-border)",
              borderRadius: 8,
              padding: "8px 10px",
            }}
          >
            {searchError}
          </div>
        )}
        <div style={{ display: "grid", gap: 8 }}>
          {candidates.map((c) => {
            const topSkills = Object.entries(c.verifiedLevels).slice(0, 4);
            const isSelected = selectedGrowth?.learnerId === c.learnerId;
            return (
              <button
                key={c.learnerId}
                type="button"
                onClick={() => void loadGrowth(c.learnerId)}
                aria-expanded={isSelected || growthLoadingId === c.learnerId}
                aria-controls="recruiter-growth-timeline"
                style={{
                  width: "100%",
                  textAlign: "left",
                  border: isSelected ? "1.5px solid var(--sp-accent)" : "1px solid var(--sp-border)",
                  background: "var(--sp-surface-muted)",
                  color: "var(--sp-text)",
                  borderRadius: 8,
                  padding: 10,
                  cursor: "pointer",
                }}
              >
                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 6 }}>
                  <strong className="sp-mono" style={{ fontSize: 13 }}>{c.handle}</strong>
                  <span style={{ fontSize: 12, fontWeight: 700, color: "var(--sp-accent)" }}>
                    Match: {Math.round(c.matchScore * 100)}%
                  </span>
                </div>
                <div style={{ fontSize: 11.5, color: "var(--sp-text-muted)", marginTop: 3 }}>
                  Target: {c.targetRole} · Lang: {c.preferredLanguage} · {c.weeklyHours}h/wk
                </div>
                {topSkills.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 6 }}>
                    {topSkills.map(([sid, lvl]) => (
                      <span key={sid} className="sp-badge sp-mono">
                        {sid}: L{lvl}
                      </span>
                    ))}
                  </div>
                )}
                {growthLoadingId === c.learnerId && (
                  <div role="status" style={{ fontSize: 11, color: "var(--sp-text-muted)", marginTop: 6 }}>
                    Loading growth timeline…
                  </div>
                )}
              </button>
            );
          })}
        </div>
        {!presetsLoading && !presetError && presets.length > 0 && !searchLoading && !searchError && candidates.length === 0 && (
          <div style={{ fontSize: 12, color: "var(--sp-text-muted)" }}>No candidates matched this preset.</div>
        )}
      </div>

      {growthError && (
        <div
          role="alert"
          style={{
            fontSize: 12,
            color: "var(--sp-danger)",
            background: "var(--sp-danger-bg)",
            border: "1px solid var(--sp-danger-border)",
            borderRadius: 8,
            padding: "8px 10px",
          }}
        >
          {growthError}
        </div>
      )}

      {selectedGrowth && (
        <div
          id="recruiter-growth-timeline"
          className="sp-card"
          style={{ borderLeft: "4px solid var(--sp-accent)", background: "var(--sp-accent-bg)" }}
        >
          <strong style={{ fontSize: 13.5 }}>
            Skill Growth Timeline — <span className="sp-mono">{selectedGrowth.handle}</span>
          </strong>
          <div style={{ fontSize: 11.5, color: "var(--sp-text-muted)", marginTop: 2 }}>{selectedGrowth.note}</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
            {selectedGrowth.summary.map((s) => (
              <span key={s.stage} className="sp-badge sp-mono">
                {s.stage}: {s.avgLevel !== null ? `avg L${s.avgLevel} (${s.count} skills)` : "no attempts yet"}
              </span>
            ))}
          </div>
          {selectedGrowth.timeline.length > 0 ? (
            <div style={{ display: "grid", gap: 4, marginTop: 8 }}>
              {selectedGrowth.timeline.map((row, idx) => (
                <div
                  key={`${row.skill_id}-${idx}`}
                  style={{
                    fontSize: 12,
                    display: "flex",
                    flexWrap: "wrap",
                    justifyContent: "space-between",
                    borderTop: "1px solid var(--sp-border)",
                    paddingTop: 5,
                  }}
                >
                  <span>
                    <strong className="sp-mono">{row.skill_id}</strong> {row.skill_name}
                  </span>
                  <span className="sp-mono">
                    L{row.level} · {formatTimelineDate(row.created_at, row.data_origin)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ fontSize: 12, color: "var(--sp-text-muted)", marginTop: 8 }}>
              No skill growth entries yet.
            </div>
          )}
        </div>
      )}
    </section>
  );
}
