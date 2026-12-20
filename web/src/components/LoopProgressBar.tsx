import React from "react";
import { IconChevronRight } from "./Icons";
import type { Tab } from "./Navbar";

const STEPS: { id: Tab; num: string; label: string }[] = [
  { id: "assess", num: "1", label: "Assess" },
  { id: "roadmap", num: "2", label: "Roadmap" },
  { id: "verify", num: "3", label: "Verify" },
  { id: "recruiter", num: "4", label: "Recruiter" },
];

export const LoopProgressBar: React.FC<{
  activeTab: Tab;
  allowedTabs: Tab[];
  onNavigate: (tab: Tab) => void;
}> = ({ activeTab, allowedTabs, onNavigate }) => {
  const activeIdx = STEPS.findIndex((s) => s.id === activeTab);

  return (
    <div
      aria-label="SkillProof 4-step journey"
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 6,
        padding: "8px 10px",
        marginBottom: 12,
        borderRadius: 10,
        background: "var(--sp-surface)",
        border: "1px solid var(--sp-border)",
        boxShadow: "var(--sp-shadow)",
      }}
    >
      {STEPS.map((step, idx) => {
        const isCurrent = step.id === activeTab;
        const isDone = activeIdx > idx;
        const canClick = allowedTabs.includes(step.id);

        return (
          <React.Fragment key={step.id}>
            <button
              type="button"
              disabled={!canClick}
              onClick={() => canClick && onNavigate(step.id)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                padding: "4px 8px",
                borderRadius: 999,
                fontSize: 11.5,
                fontWeight: isCurrent ? 700 : 500,
                border: isCurrent
                  ? "1px solid var(--sp-accent)"
                  : "1px solid transparent",
                background: isCurrent
                  ? "var(--sp-accent-bg)"
                  : isDone
                    ? "var(--sp-surface-muted)"
                    : "transparent",
                color: isCurrent
                  ? "var(--sp-accent)"
                  : canClick
                    ? "var(--sp-text)"
                    : "var(--sp-text-muted)",
                cursor: canClick ? "pointer" : "not-allowed",
                opacity: canClick ? 1 : 0.45,
              }}
            >
              <span
                className="sp-mono"
                style={{
                  width: 17,
                  height: 17,
                  borderRadius: 999,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 10,
                  fontWeight: 700,
                  background: isCurrent
                    ? "var(--sp-accent)"
                    : "var(--sp-surface-muted)",
                  color: isCurrent
                    ? "var(--sp-primary-text)"
                    : "var(--sp-text-muted)",
                  border: "1px solid var(--sp-border-strong)",
                }}
              >
                {step.num}
              </span>
              <span>{step.label}</span>
            </button>
            {idx < STEPS.length - 1 && (
              <span style={{ color: "var(--sp-text-muted)", display: "inline-flex" }}>
                <IconChevronRight size={12} />
              </span>
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
};
