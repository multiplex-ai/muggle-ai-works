import * as fs from "node:fs";
import * as path from "node:path";

import { NO_SKILL_LABEL, PLUGIN_SKILLS_DIR, ROUTING_EVAL_SET_BRAIN_SUBPATH } from "./constants.js";
import type { RoutingQuery } from "./types.js";

/** The problems in the routing eval set: a query without text or a real skill, or one that repeats. */
export function inspectRoutingQueries(brainDir: string): string[] {
  const evalSetPath = path.join(brainDir, ...ROUTING_EVAL_SET_BRAIN_SUBPATH);
  const routingQueries = JSON.parse(fs.readFileSync(evalSetPath, "utf8")) as RoutingQuery[];
  if (!Array.isArray(routingQueries) || routingQueries.length === 0) throw new Error(`no queries in ${evalSetPath}`);
  const seenQueries = new Set<string>();
  return routingQueries.flatMap((routingQuery, index) => {
    const queryText = routingQuery.query;
    if (typeof queryText !== "string" || !queryText.trim()) return [`query ${index + 1} has no text`];
    const problems: string[] = [];
    const normalizedQuery = queryText.trim().toLowerCase();
    if (seenQueries.has(normalizedQuery)) problems.push(`"${queryText}" repeats`);
    seenQueries.add(normalizedQuery);
    const skillName = routingQuery.expected_skill;
    const isRealSkill = Boolean(skillName) && fs.existsSync(path.join(PLUGIN_SKILLS_DIR, skillName, "SKILL.md"));
    if (skillName !== NO_SKILL_LABEL && !isRealSkill) problems.push(`"${queryText}" expects ${skillName}, which is no skill`);
    return problems;
  });
}
