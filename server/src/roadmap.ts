// Prerequisite-aware gap map & week-by-week roadmap generator.
import { pool } from "./db.js";

const LANG_CODE_TO_NAME: Record<string, string> = {
  en: "English",
  hi: "Hindi",
  kn: "Kannada",
  te: "Telugu",
  mr: "Marathi",
  english: "English",
  hindi: "Hindi",
  kannada: "Kannada",
  telugu: "Telugu",
  marathi: "Marathi",
};

function normalizeLangName(raw?: string | null): string {
  if (!raw) return "English";
  return LANG_CODE_TO_NAME[raw.trim().toLowerCase()] ?? raw.trim();
}

export interface RoadmapOptions {
  weeklyHours?: number;
  lowDataOnly?: boolean;
}

export async function generateRoadmap(
  learnerId: string,
  roleIdOverride?: string,
  preferredLangOverride?: string,
  options?: RoadmapOptions
) {
  const learnerRes = await pool.query(
    "SELECT learner_id, handle, preferred_language, connectivity, weekly_hours, target_role FROM learners WHERE learner_id = $1",
    [learnerId]
  );
  if (!learnerRes.rows[0]) return null;
  const learner = learnerRes.rows[0];
  const roleId = roleIdOverride || learner.target_role || "J01";
  const preferredLang = normalizeLangName(preferredLangOverride || learner.preferred_language);
  const rawHours =
    typeof options?.weeklyHours === "number" && Number.isFinite(options.weeklyHours)
      ? options.weeklyHours
      : Number(learner.weekly_hours || 6);
  const weeklyHours = Math.min(40, Math.max(1, Math.round(rawHours)));
  const lowDataPreferred =
    typeof options?.lowDataOnly === "boolean"
      ? options.lowDataOnly
      : ["low", "patchy", "2g", "3g", "slow"].some((k) =>
          String(learner.connectivity ?? "").toLowerCase().includes(k)
        );

  // Latest verified skill levels per skill
  const levelsRes = await pool.query(
    `SELECT DISTINCT ON (skill_id) skill_id, level
     FROM skill_evidence WHERE learner_id = $1
     ORDER BY skill_id, created_at DESC NULLS LAST, id DESC`,
    [learnerId]
  );
  const currentLevels = new Map<string, number>();
  for (const r of levelsRes.rows) currentLevels.set(r.skill_id, Number(r.level));

  // All skills & prerequisite graph
  const skillsRes = await pool.query("SELECT skill_id, name, prerequisites FROM skills");
  const skillMap = new Map<string, { name: string; prereqs: string[] }>();
  for (const s of skillsRes.rows) {
    skillMap.set(s.skill_id, { name: s.name, prereqs: s.prerequisites ?? [] });
  }

  // Required skills for role
  const roleSkillsRes = await pool.query(
    `SELECT rs.skill_id, rs.min_level, s.name
     FROM role_skills rs JOIN skills s ON s.skill_id = rs.skill_id
     WHERE rs.role_id = $1 ORDER BY rs.skill_id`,
    [roleId]
  );

  let met = 0;
  let gap = 0;
  let blockedByPrereq = 0;

  const skillStatuses = roleSkillsRes.rows.map((rs) => {
    const current = currentLevels.get(rs.skill_id) ?? 0;
    const required = Number(rs.min_level);
    if (current >= required) {
      met++;
      return { skillId: rs.skill_id, name: rs.name, current, required, status: "met" as const, blockedBy: [] as string[] };
    }
    const prereqs = skillMap.get(rs.skill_id)?.prereqs ?? [];
    const unmetPrereqs = prereqs.filter((p) => (currentLevels.get(p) ?? 0) < 1);
    if (unmetPrereqs.length > 0) {
      blockedByPrereq++;
      return { skillId: rs.skill_id, name: rs.name, current, required, status: "blocked_by_prereq" as const, blockedBy: unmetPrereqs };
    }
    gap++;
    return { skillId: rs.skill_id, name: rs.name, current, required, status: "gap" as const, blockedBy: [] as string[] };
  });

  // Kahn's topological order for gap/blocked skills (prerequisites first)
  const pendingIds = skillStatuses.filter((s) => s.status !== "met").map((s) => s.skillId);
  const pendingSet = new Set(pendingIds);
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const id of pendingIds) {
    inDegree.set(id, 0);
    adj.set(id, []);
  }
  for (const id of pendingIds) {
    for (const p of skillMap.get(id)?.prereqs ?? []) {
      if (pendingSet.has(p)) {
        adj.get(p)!.push(id);
        inDegree.set(id, (inDegree.get(id) ?? 0) + 1);
      }
    }
  }
  const queue = pendingIds.filter((id) => (inDegree.get(id) ?? 0) === 0);
  const orderedIds: string[] = [];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    orderedIds.push(cur);
    for (const nxt of adj.get(cur) ?? []) {
      inDegree.set(nxt, (inDegree.get(nxt) ?? 0) - 1);
      if ((inDegree.get(nxt) ?? 0) === 0) queue.push(nxt);
    }
  }
  for (const id of pendingIds) {
    if (!orderedIds.includes(id)) orderedIds.push(id);
  }

  // Pick best resource per ordered gap skill using language-fallback chain & low-data preference
  const langOrder = [preferredLang, "English", "Hindi"].filter(
    (v, idx, arr) => arr.indexOf(v) === idx
  );
  const allRes = await pool.query("SELECT * FROM resources");
  const resourcesBySkill = new Map<string, typeof allRes.rows>();
  for (const r of allRes.rows) {
    if (!resourcesBySkill.has(r.skill_id)) resourcesBySkill.set(r.skill_id, []);
    resourcesBySkill.get(r.skill_id)!.push(r);
  }

  type PlannedItem = {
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
  };

  const plannedItems: PlannedItem[] = [];
  for (const skillId of orderedIds) {
    const candidates = resourcesBySkill.get(skillId) ?? [];
    if (candidates.length === 0) continue;

    const st = skillStatuses.find((s) => s.skillId === skillId)!;
    const neededLevel = Math.min(4, st.current + 1);

    const scored = [...candidates].sort((a, b) => {
      const la = langOrder.indexOf(a.language);
      const lb = langOrder.indexOf(b.language);
      const langRankA = la === -1 ? 99 : la;
      const langRankB = lb === -1 ? 99 : lb;
      if (langRankA !== langRankB) return langRankA - langRankB;

      if (lowDataPreferred) {
        const da = a.data_use === "low" ? 0 : a.data_use === "medium" ? 1 : 2;
        const db = b.data_use === "low" ? 0 : b.data_use === "medium" ? 1 : 2;
        if (da !== db) return da - db;
      }

      const fitA = Math.abs(a.teaches_up_to_level - neededLevel);
      const fitB = Math.abs(b.teaches_up_to_level - neededLevel);
      return fitA - fitB;
    });

    const pick = scored[0];
    const isFallback = pick.language !== preferredLang;
    plannedItems.push({
      resourceId: pick.resource_id,
      title: pick.title,
      skillId,
      skillName: st.name,
      type: pick.type,
      minutes: Number(pick.minutes),
      dataUse: pick.data_use,
      language: pick.language,
      languageFallback: isFallback,
      fallbackBadge: isFallback ? `Fallback: ${pick.language} (no ${preferredLang} resource in kit)` : null,
      source: pick.source,
    });
  }

  // Pack into weekly buckets sized by weeklyHours * 60
  const budgetMin = Math.max(60, weeklyHours * 60);
  const weeks: { week: number; plannedMinutes: number; items: PlannedItem[] }[] = [];
  for (const item of plannedItems) {
    const last = weeks[weeks.length - 1];
    if (last && last.plannedMinutes + item.minutes <= budgetMin) {
      last.items.push(item);
      last.plannedMinutes += item.minutes;
    } else {
      weeks.push({ week: weeks.length + 1, plannedMinutes: item.minutes, items: [item] });
    }
  }

  return {
    learnerId,
    roleId,
    weeklyHours,
    preferredLanguage: preferredLang,
    lowDataPreferred,
    gapSummary: { met, gap, blockedByPrereq },
    skills: skillStatuses,
    weeks,
  };
}
