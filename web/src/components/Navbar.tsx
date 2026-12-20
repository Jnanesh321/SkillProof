import React from "react";
import translations from "../i18n/translations.json";
import { IconLogOut, IconSliders, IconUser } from "./Icons";
import type { AuthUser } from "./LoginModal";

export type Lang = "en" | "kn" | "hi";
export type Tab = "assess" | "roadmap" | "verify" | "recruiter" | "fairness";

interface NavbarProps {
  activeTab: Tab;
  allowedTabs: Tab[];
  onTabChange: (tab: Tab) => void;
  lang: Lang;
  onLangChange: (lang: Lang) => void;
  engineLabel: string;
  user: AuthUser | null;
  prefsOpen: boolean;
  onTogglePrefs: () => void;
  onOpenAuth: () => void;
  onSignOut: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  allowedTabs,
  onTabChange,
  lang,
  onLangChange,
  engineLabel,
  user,
  prefsOpen,
  onTogglePrefs,
  onOpenAuth,
  onSignOut,
}) => {
  const t = translations[lang];

  return (
    <header style={{ marginBottom: 12 }}>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: 8,
          marginBottom: 8,
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <h1 style={{ margin: 0, fontSize: 20, letterSpacing: -0.4 }}>SkillProof</h1>
            <span
              style={{
                fontSize: 11,
                fontWeight: 600,
                padding: "2px 8px",
                borderRadius: 999,
                background: engineLabel.includes("Live")
                  ? "var(--sp-success-bg)"
                  : "var(--sp-accent-bg)",
                color: engineLabel.includes("Live")
                  ? "var(--sp-success)"
                  : "var(--sp-accent)",
                border: engineLabel.includes("Live")
                  ? "1px solid var(--sp-success-border)"
                  : "1px solid var(--sp-accent-border)",
              }}
            >
              {engineLabel}
            </span>
          </div>
          <div style={{ fontSize: 12, color: "var(--sp-text-muted)", marginTop: 2 }}>
            {t.tagline}
          </div>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 5, alignItems: "center" }}>
          <div style={{ display: "flex", gap: 3 }} role="group" aria-label="Language">
            {(["en", "kn", "hi"] as Lang[]).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => onLangChange(code)}
                className={`sp-btn ${lang === code ? "sp-btn-primary" : ""}`}
                style={{ padding: "4px 8px", fontSize: 11.5 }}
              >
                {code === "en" ? "EN" : code === "kn" ? "ಕನ್ನಡ" : "हिन्दी"}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onTogglePrefs}
            className={`sp-btn ${prefsOpen ? "sp-btn-accent" : ""}`}
            style={{ padding: "4px 8px", fontSize: 11.5 }}
          >
            <IconSliders size={13} /> Customize
          </button>
        </div>
      </div>

      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 8,
          paddingBottom: 8,
          borderBottom: "1px solid var(--sp-border)",
        }}
      >
        <nav style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
          {allowedTabs.map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => onTabChange(tab)}
              className={`sp-btn ${activeTab === tab ? "sp-btn-primary" : ""}`}
              style={{ padding: "5px 10px", fontSize: 12 }}
            >
              {tab === "assess" || tab === "roadmap" ? t.learnerSections[tab] : t.tabs[tab]}
            </button>
          ))}
        </nav>

        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          {user ? (
            <>
              <span className="sp-badge sp-mono" title={`Role: ${user.role}`}>
                <IconUser size={12} />
                {user.handle} ({user.role})
              </span>
              <button
                type="button"
                onClick={onOpenAuth}
                className="sp-btn"
                style={{ padding: "4px 8px", fontSize: 11 }}
              >
                Switch Role
              </button>
              <button
                type="button"
                onClick={onSignOut}
                className="sp-btn"
                aria-label="Sign out"
                title="Sign out"
                style={{ padding: "4px 8px", fontSize: 11 }}
              >
                <IconLogOut size={12} />
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="sp-btn sp-btn-primary"
              style={{ padding: "4px 10px", fontSize: 11.5 }}
            >
              Sign In
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
