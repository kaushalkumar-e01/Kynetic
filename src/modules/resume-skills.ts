import type { SourceClaim } from "./expansion-contracts";
import { canonicalSkill, skillParts } from "./technology-skills";

const skillHeading =
  /^(?:(?:technical|core|professional|relevant|computer|key|software|programming)\s+)?(?:skills|technologies|tech stack|programming languages|tools(?:\s+and\s+technologies)?)(?:\s*&\s*(?:tools|technologies))?$/i;
const sectionEnd =
  /^(?:(?:work|professional|relevant|employment)\s+experience|experience|work history|employment|education|projects|certifications?|awards|publications|interests|references|(?:professional\s+)?summary|objective|languages|volunteering|achievements|activities)\b/i;
const group =
  /^(?:(?:programming|scripting|query)\s+)?(?:languages|frameworks(?:\s*(?:&|and)\s*libraries)?|libraries|databases|tools|platforms|cloud(?:\s*(?:&|and)\s*devops)?|devops|frontend|backend|testing|methodologies|operating systems|other)\s*:\s*/i;
export const resumeClaimNote = "Listed in the résumé’s skills section.";
export const literalClaimNote =
  "Proposed literal mention; review its meaning. A mention is not a skill claim.";

const inlineSkillHeading =
  /(?:^|[.\s])(?:(?:technical|core|professional|relevant|computer|key|software|programming)\s+)?(?:skills|technologies|tech stack|programming languages|tools(?:\s+and\s+technologies)?)(?:\s*&\s*(?:tools|technologies))?\s*:/gi;
const inlineSectionEnd =
  /(?:^|[.\s])(?:(?:work|professional|relevant|employment)\s+experience|experience|work history|employment|education|projects|certifications?|awards|publications|interests|references|(?:professional\s+)?summary|objective|languages|volunteering|achievements|activities)\s*:/i;

function collectSkillsFromSlice(
  line: string,
  baseOffset: number,
  claims: Map<string, SourceClaim>,
) {
  for (const match of line.matchAll(/[^,;|•▪●]+/g)) {
    const item = match[0];
    const withoutMarkup = item.trimStart().replace(/^\*\*|^__/, "");
    const label = withoutMarkup.match(group)?.[0] || "";
    const trimmed = withoutMarkup
      .slice(label.length)
      .replace(/^\*\*|^__/, "")
      .trimStart()
      .replace(/[\s*_]+$/, "");
    const name = trimmed
      .replace(
        /\s*\((?:basic|intermediate|advanced|beginner|proficient)\)$/i,
        "",
      )
      .replace(/\.+$/, "")
      .trimEnd();
    if (
      name.length > 80 ||
      !/^[.\p{L}\p{N}][\p{L}\p{N} .+#/()&-]*$/u.test(name) ||
      /\b(?:no|not|without|learning|interested|familiarity|experience with|years? of|none|n\/a)\b/i.test(
        name,
      )
    )
      continue;
    const parts = skillParts(name);
    if (parts.length === 1 && name.split(/\s+/).length > 5) continue;
    const start =
      baseOffset +
      match.index +
      item.indexOf(name, item.length - withoutMarkup.length + label.length);
    for (const part of parts) {
      const skill = canonicalSkill(part.label);
      if (claims.has(skill)) continue;
      claims.set(skill, {
        skill,
        start: start + part.offset,
        end: start + part.offset + part.label.length,
        stance: "claimed",
        note: resumeClaimNote,
      });
      if (claims.size >= 200) return;
    }
  }
}

export function resumeSkills(content: string) {
  const claims = new Map<string, SourceClaim>();
  let active = false;
  for (const row of content.matchAll(/[^\r\n]+/g)) {
    const raw = row[0];
    const stripped = raw.replace(
      /^\s*(?:#{1,6}\s+|[-*•▪●]\s+)?(?:\*\*|__)?/,
      "",
    );
    const leading = raw.length - stripped.length;
    const colon = stripped.indexOf(":");
    const heading = (colon < 0 ? stripped : stripped.slice(0, colon))
      .replace(/[*_]/g, "")
      .trim();
    const explicit = skillHeading.test(heading);
    if (explicit) active = true;
    else if (
      (sectionEnd.test(heading) && !group.test(stripped)) ||
      /^\s*#/.test(raw)
    )
      active = false;

    if (active && !(explicit && colon < 0)) {
      const itemsStart = explicit ? colon + 1 : 0;
      collectSkillsFromSlice(
        stripped.slice(itemsStart),
        row.index + leading + itemsStart,
        claims,
      );
      if (claims.size >= 200) return [...claims.values()];
      continue;
    }

    // Handle PDF text extracted without line breaks around inline headings.
    // Require at least 2 delimited skills so incidental single-item mentions
    // in ordinary documents (e.g. "Skills: Python.") are not treated as resume sections.
    if (!active) {
      for (const inlineMatch of raw.matchAll(inlineSkillHeading)) {
        const afterColon = inlineMatch.index + inlineMatch[0].length;
        const rest = raw.slice(afterColon);
        const endMatch = inlineSectionEnd.exec(rest);
        const slice = endMatch ? rest.slice(0, endMatch.index) : rest;
        const inlineClaims = new Map<string, SourceClaim>();
        collectSkillsFromSlice(slice, row.index + afterColon, inlineClaims);
        if (inlineClaims.size >= 2) {
          for (const [k, v] of inlineClaims) {
            if (!claims.has(k)) claims.set(k, v);
            if (claims.size >= 200) return [...claims.values()];
          }
        }
      }
    }
  }
  return [...claims.values()];
}
