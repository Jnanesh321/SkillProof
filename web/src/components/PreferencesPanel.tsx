import React from "react";
import { IconMoon, IconSun } from "./Icons";
import type { Lang } from "./Navbar";

export type ThemeMode = "light" | "dark";
export type TextScale = "standard" | "large";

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

export const PreferencesPanel: React.FC<{
  open: boolean;
  onClose: () => void;
  roleId: string;
  onRoleChange: (r: string) => void;
  weeklyHours: number;
  onWeeklyHoursChange: (h: number) => void;
  lowDataOnly: boolean;
  onLowDataChange: (v: boolean) => void;
  lang: Lang;
  onLangChange: (l: Lang) => void;
  theme: ThemeMode;
  onThemeChange: (t: ThemeMode) => void;
  textScale: TextScale;
  onTextScaleChange: (s: TextScale) => void;
}> = ({
  open,
  onClose,
  roleId,
  onRoleChange,
  weeklyHours,
  onWeeklyHoursChange,
  lowDataOnly,
  onLowDataChange,
  lang,
  onLangChange,
  theme,
  onThemeChange,
  textScale,
  onTextScaleChange,
}) => {
  if (!open) return null;

  return (
    <section
      aria-label="Preferences"
      className="sp-card"
      style={{
        marginBottom: 12,
        borderLeft: "4px solid var(--sp-accent)",
        display: "grid",
        gap: 12,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <strong style={{ fontSize: 13.5 }}>Customize Learning &amp; Interface</strong>
        <button type="button" onClick={onClose} className="sp-btn" style={{ padding: "3px 8px", fontSize: 11 }}>
          Done
        </button>
      </div>

      <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
        <label htmlFor="pref-role" style={{ fontSize: 12, fontWeight: 600 }}>
          Target Job Role
          <select
            id="pref-role"
            name="prefRole"
            value={roleId}
            onChange={(e) => onRoleChange(e.target.value)}
            style={{ width: "100%", padding: "6px 8px", marginTop: 4, fontSize: 12.5 }}
          >
            {ROLES.map((r) => (
              <option key={r.id} value={r.id}>{r.label}</option>
            ))}
          </select>
        </label>

        <label htmlFor="pref-hours" style={{ fontSize: 12, fontWeight: 600 }}>
          Weekly Study Hours: <span className="sp-mono">{weeklyHours}h / week</span>
          <input
            id="pref-hours"
            name="prefHours"
            type="range"
            min={4}
            max={20}
            value={weeklyHours}
            onChange={(e) => onWeeklyHoursChange(Number(e.target.value))}
            style={{ width: "100%", marginTop: 10 }}
          />
        </label>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", justifyContent: "space-between" }}>
        <label htmlFor="pref-lowdata" style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, fontWeight: 500 }}>
          <input
            id="pref-lowdata"
            name="prefLowData"
            type="checkbox"
            checked={lowDataOnly}
            onChange={(e) => onLowDataChange(e.target.checked)}
          />
          Low-Data Mode (prefer low-bandwidth free resources)
        </label>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
          <span style={{ fontSize: 11.5, color: "var(--sp-text-muted)" }}>Language:</span>
          {(["en", "kn", "hi"] as Lang[]).map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => onLangChange(code)}
              className={`sp-btn ${lang === code ? "sp-btn-primary" : ""}`}
              style={{ padding: "3px 8px", fontSize: 11.5 }}
            >
              {code === "en" ? "EN" : code === "kn" ? "ಕನ್ನಡ" : "हिन्दी"}
            </button>
          ))}
        </div>
      </div>

      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 10,
          paddingTop: 10,
          borderTop: "1px solid var(--sp-border)",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <span style={{ fontSize: 11.5, color: "var(--sp-text-muted)" }}>Theme:</span>
          <button
            type="button"
            onClick={() => onThemeChange("light")}
            className={`sp-btn ${theme === "light" ? "sp-btn-primary" : ""}`}
            style={{ padding: "4px 9px", fontSize: 11.5 }}
          >
            <IconSun size={13} /> Light (Projector)
          </button>
          <button
            type="button"
            onClick={() => onThemeChange("dark")}
            className={`sp-btn ${theme === "dark" ? "sp-btn-primary" : ""}`}
            style={{ padding: "4px 9px", fontSize: 11.5 }}
          >
            <IconMoon size={13} /> Dark Monochrome
          </button>
        </div>

        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <span style={{ fontSize: 11.5, color: "var(--sp-text-muted)" }}>Text:</span>
          <button
            type="button"
            onClick={() => onTextScaleChange("standard")}
            className={`sp-btn ${textScale === "standard" ? "sp-btn-primary" : ""}`}
            style={{ padding: "4px 9px", fontSize: 11.5 }}
          >
            Standard
          </button>
          <button
            type="button"
            onClick={() => onTextScaleChange("large")}
            className={`sp-btn ${textScale === "large" ? "sp-btn-primary" : ""}`}
            style={{ padding: "4px 9px", fontSize: 11.5 }}
          >
            Large
          </button>
        </div>
      </div>
    </section>
  );
};
