import { ImportRow } from "../types";
import { geminiEndpoint } from "./gemini";

export const PRESET_CASE_TYPES: string[] = [
  "Bullying",
  "Tardiness",
  "Vaping",
  "Cutting Classes",
  "Physical fighting",
  "Cheating",
  "Academic Dishonesty",
  "Classroom disruption",
  "Defiance / non-compliance",
  "Insubordination",
  "Vandalism / property damage",
  "Theft & dishonesty",
  "Inappropriate language",
  "Dress Code Violation",
  "Unauthorized Phone Usage",
  "Loitering During Class Hours",
  "Gambling",
  "Substance use",
  "Substance possession",
  "Gang-related behaviour",
  "Assault on staff",
  "Weapons possession",
  "Threats & intimidation",
  "Sexual harassment",
  "Peer relationship issues",
  "Family problems",
  "Self-esteem & identity",
  "Adjustment difficulties",
  "Grief & loss",
  "Gender & sexuality",
  "Social media issues",
  "Self-harm & suicide risk",
  "Anxiety & depression",
  "Trauma & abuse",
  "Crisis intervention",
  "Poor academic performance",
  "Learning difficulties",
  "Study skills & habits",
  "Absenteeism / tardiness",
  "Course selection",
  "Dropout prevention",
  "Truancy / skipping",
  "Vandalism",
];

// Offline keyword rules, most serious first: the first match wins. Word stems end in \w*
// ("vandal" also matches "vandalized"); complete words end in \b.
const KEYWORD_MAPPINGS: { pattern: RegExp; category: string }[] = [
  // Safety first: "cutting wrist" must never be filed as cutting classes.
  { pattern: /\b(suicid\w*|self[\s-]*harm\w*|self[\s-]*injur\w*|(cut|cuts|cutting|slash\w*)\s+(his|her|their|my|own|the)?\s*(own\s+)?(wrist|arm)s?|wrist[\s-]*cutting|hurt(s|ing)?\s+(him|her|them)sel(f|ves))\b/i, category: "Self-harm & suicide risk" },
  { pattern: /\b(sexual\w*|catcall\w*|indecent|unwanted touch\w*|molest\w*|grop(ed|ing))\b/i, category: "Sexual harassment" },
  { pattern: /\b(weapons?|knife|knives|blades?|cutter|guns?|brass knuckles?|sharp object|pointed object)\b/i, category: "Weapons possession" },

  { pattern: /\b(vap(e|es|ed|ing)|e-?cig\w*|electronic cigarette|juul|relx|smok(e|ed|ing) (in|inside) (the )?(cr|comfort room|campus|school|classroom))\b/i, category: "Vaping" },
  { pattern: /\b(bull(y|ied|ies|ying)|cyber-?bull\w*|teas(ed|ing)|ridicul\w*|harass\w*|mock(ed|ing))\b/i, category: "Bullying" },
  { pattern: /\b(threat\w*|intimidat\w*)\b/i, category: "Threats & intimidation" },
  { pattern: /\b(absenteeism|habitual(ly)? absent|(excessive|frequent|repeated) absences?)\b/i, category: "Absenteeism / tardiness" },
  { pattern: /^\s*late\s*$|\b(tardy|tardiness|latecomer|(arriv\w*|c[ao]me|comes|coming|always|often|frequently|habitual(ly)?|repeatedly|usually) late|late (for|to) (class|school|the)|late arrivals?|flag ceremony)\b/i, category: "Tardiness" },
  { pattern: /\b(cut(ting)? class(es)?|cutting|skip(ped|ping|s)?( class(es)?)?|truan\w*|absent without leave)\b/i, category: "Cutting Classes" },
  { pattern: /\b(cheat\w*|plagiar\w*|kodigo|copying|exam leak|test leak|academic dishonest\w*)\b/i, category: "Cheating" },
  { pattern: /\b(fight\w*|fought|brawl\w*|punch\w*|altercation|slapp?(ed|ing)|kick(ed|ing)|scuffle|hit (a )?classmate)\b/i, category: "Physical fighting" },
  { pattern: /\b(vandal\w*|property damage|damag(e|ed|ing)|defac\w*|graffiti|broken window|destruction of school property|carved desk)\b/i, category: "Vandalism / property damage" },
  { pattern: /\b(theft|steal\w*|stole|stolen|robbery|shoplifting|took money|taking money|pocketed)\b/i, category: "Theft & dishonesty" },
  { pattern: /\b(profanity|curs(ed|ing)|bad words?|foul language|vulgar\w*|swearing|inappropriate language)\b/i, category: "Inappropriate language" },
  { pattern: /\b(insubordinat\w*|defian\w*|disrespect\w*|refused to obey|non-compliance|rude to teacher|talking back)\b/i, category: "Insubordination" },
  { pattern: /\b(dress code|uniform|haircut|hair color|piercing|earrings?|no id|unauthorized attire|civilian clothes)\b/i, category: "Dress Code Violation" },
  { pattern: /\b(phones?|cell ?phones?|gadgets?|mobile games|playing games)\b/i, category: "Unauthorized Phone Usage" },
  { pattern: /\b(loiter\w*|roaming|tambay|wandering)\b/i, category: "Loitering During Class Hours" },
  { pattern: /\b(gambl\w*|betting|playing cards for money|tong-its|pusoy|cara y cruz)\b/i, category: "Gambling" },
  { pattern: /\b(alcohol|liquor|beer|drunk|drinking|drugs?|marijuana|weed|shabu|substance)\b/i, category: "Substance use" },
  { pattern: /\b(trauma\w*|abus(e|ed|ive))\b/i, category: "Trauma & abuse" },
  { pattern: /\b(depress\w*|anxi\w*|panic attacks?|mental health|emotional breakdown)\b/i, category: "Anxiety & depression" },
  { pattern: /\b(peers?|friendship|(conflict|misunderstanding|quarrel) with (a )?friends?)\b/i, category: "Peer relationship issues" },
  { pattern: /\b(family|home problems?|domestic|parents? (separat\w*|conflict))\b/i, category: "Family problems" },
  { pattern: /\b(poor academic|failing (grades?|marks?)|failed (a |the )?(subject|exam|quiz)\w*|low scores?|academic difficult\w*|struggling in class)\b/i, category: "Poor academic performance" },
];

/**
 * Normalizes and categorizes a case string using exact matching,
 * preset canonical matching, and semantic heuristic rules.
 */
export function smartCategorizeCase(caseStr: string, description?: string): string {
  const trimmed = (caseStr || "").trim();
  const descTrimmed = (description || "").trim();
  
  if (!trimmed && !descTrimmed) return "Others";

  const lowerCase = trimmed.toLowerCase();

  // 1. Direct exact or lowercase match with presets
  for (const preset of PRESET_CASE_TYPES) {
    if (preset.toLowerCase() === lowerCase) {
      return preset;
    }
  }

  // 2. Direct match with slash split
  for (const preset of PRESET_CASE_TYPES) {
    const parts = preset.toLowerCase().split("/").map((p) => p.trim());
    if (parts.includes(lowerCase)) {
      return preset;
    }
  }

  // 3. Self-harm in the notes outranks an unclear type: "Cutting" may not mean classes
  const selfHarm = KEYWORD_MAPPINGS[0];
  if (selfHarm.pattern.test(descTrimmed)) return selfHarm.category;

  // 4. Keywords in the case type itself, then in the notes
  for (const text of [trimmed, descTrimmed]) {
    const match = text && KEYWORD_MAPPINGS.find((mapping) => mapping.pattern.test(text));
    if (match) return match.category;
  }

  // 5. Part of a listed type (short fragments would match by accident)
  if (lowerCase.length >= 4) {
    for (const preset of PRESET_CASE_TYPES) {
      if (lowerCase.includes(preset.toLowerCase()) || preset.toLowerCase().includes(lowerCase)) {
        return preset;
      }
    }
  }

  return trimmed || "Others";
}

/**
 * Batch categorizes import rows using AI (in batches to minimize API latency and respect rate limits),
 * with instant fallback to smart heuristics. Case notes are only sent to Gemini when
 * `includeNotes` is true (Settings → Guidance AI).
 */
export async function batchCategorizeRowsWithAi(
  rows: ImportRow[],
  apiKey?: string,
  onProgress?: (progressPercent: number) => void,
  includeNotes = false
): Promise<{ updatedRows: ImportRow[]; modifiedCount: number; aiFallbackCount: number }> {
  if (!rows || rows.length === 0) {
    return { updatedRows: [], modifiedCount: 0, aiFallbackCount: 0 };
  }

  let modifiedCount = 0;
  /** Rows classified offline because the Gemini request failed (reported to the user). */
  let aiFallbackCount = 0;

  // If no Gemini key is available, use high-accuracy offline heuristic categorization
  if (!apiKey || !apiKey.trim()) {
    const updatedRows = rows.map((row, idx) => {
      const newCategory = smartCategorizeCase(row.case, row.description);
      if (onProgress) onProgress(Math.round(((idx + 1) / rows.length) * 100));
      if (newCategory && newCategory !== row.case) {
        modifiedCount++;
        return { ...row, case: newCategory };
      }
      return row;
    });
    return { updatedRows, modifiedCount, aiFallbackCount };
  }

  // With API key, process in chunks of 10 rows
  const CHUNK_SIZE = 10;
  const updatedRows: ImportRow[] = [...rows];

  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    const chunk = rows.slice(i, i + CHUNK_SIZE);
    
    try {
      const chunkPrompt = `You are a school guidance counseling classifier. Classify each numbered student incident into EXACTLY ONE valid category from this list:
${JSON.stringify(PRESET_CASE_TYPES)}

Incidents to classify:
${chunk.map((r, idx) => `${idx + 1}. Case: "${r.case}"${includeNotes ? ` | Notes: "${r.description || ""}"` : ""}`).join("\n")}

Respond ONLY with a JSON array of category strings matching each item in order.
Example format:
["Vaping", "Bullying", "Tardiness"]`;

      const response = await fetch(
        geminiEndpoint(apiKey, "generateContent"),
        {
          signal: AbortSignal.timeout(90_000),
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: chunkPrompt }] }],
            generationConfig: {
              temperature: 0.1,
              responseMimeType: "application/json",
            },
          }),
        }
      );

      if (response.ok) {
        const data = await response.json();
        const jsonText = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        let parsedCategories: string[] = [];
        try {
          parsedCategories = JSON.parse(jsonText);
        } catch {
          parsedCategories = [];
        }

        chunk.forEach((row, chunkIdx) => {
          const globalIdx = i + chunkIdx;
          const aiCategory = parsedCategories[chunkIdx];
          const matched = aiCategory ? PRESET_CASE_TYPES.find(p => p.toLowerCase() === aiCategory.toLowerCase()) : null;
          const finalCategory = matched || smartCategorizeCase(row.case, row.description);

          if (finalCategory && finalCategory !== row.case) {
            modifiedCount++;
            updatedRows[globalIdx] = { ...row, case: finalCategory };
          }
        });
      } else {
        // Fallback for this chunk
        aiFallbackCount += chunk.length;
        chunk.forEach((row, chunkIdx) => {
          const globalIdx = i + chunkIdx;
          const fallback = smartCategorizeCase(row.case, row.description);
          if (fallback && fallback !== row.case) {
            modifiedCount++;
            updatedRows[globalIdx] = { ...row, case: fallback };
          }
        });
      }
    } catch {
      // Chunk exception fallback (offline/timeout); counted so the user is told.
      aiFallbackCount += chunk.length;
      chunk.forEach((row, chunkIdx) => {
        const globalIdx = i + chunkIdx;
        const fallback = smartCategorizeCase(row.case, row.description);
        if (fallback && fallback !== row.case) {
          modifiedCount++;
          updatedRows[globalIdx] = { ...row, case: fallback };
        }
      });
    }

    if (onProgress) {
      onProgress(Math.min(100, Math.round(((i + chunk.length) / rows.length) * 100)));
    }
  }

  return { updatedRows, modifiedCount, aiFallbackCount };
}

export interface DomainInfo {
  id: string;
  label: string;
  color: string;
  bg: string;
  border: string;
}

/** Case types as grouped in the new-case form; charts use the same grouping. */
export const CASE_CATEGORIES = [
  {
    id: "academic",
    label: "Academic",
    color: "#185FA5",
    bg: "#E6F1FB",
    border: "#B5D4F4",
    cases: [
      "Poor academic performance",
      "Learning difficulties",
      "Study skills & habits",
      "Absenteeism / tardiness",
      "Course selection",
      "Dropout prevention",
    ],
  },
  {
    id: "personal",
    label: "Personal / Social",
    color: "#0F6E56",
    bg: "#E1F5EE",
    border: "#9FE1CB",
    cases: [
      "Peer relationship issues",
      "Family problems",
      "Self-esteem & identity",
      "Adjustment difficulties",
      "Grief & loss",
      "Gender & sexuality",
      "Substance use",
      "Social media issues",
    ],
  },
  {
    id: "behavioural",
    label: "Behavioural",
    color: "#854F0B",
    bg: "#FAEEDA",
    border: "#FAC775",
    cases: [
      "Defiance / non-compliance",
      "Classroom disruption",
      "Bullying",
      "Truancy / skipping",
      "Vandalism / property damage",
      "Theft & dishonesty",
      "Inappropriate language",
      "Gang-related behaviour",
      "Substance possession",
    ],
  },
  {
    id: "crisis",
    label: "Crisis, Violence & Mental Health",
    color: "#A32D2D",
    bg: "#FCEBEB",
    border: "#F7C1C1",
    cases: [
      "Physical fighting",
      "Assault on staff",
      "Weapons possession",
      "Threats & intimidation",
      "Self-harm & suicide risk",
      "Sexual harassment",
      "Anxiety & depression",
      "Trauma & abuse",
      "Crisis intervention",
    ],
  },
];

export const CASE_DOMAINS: DomainInfo[] = [
  ...CASE_CATEGORIES.map(({ id, label, color, bg, border }) => ({ id, label, color, bg, border })),
  { id: "other", label: "Other Offenses", color: "#475569", bg: "#F1F5F9", border: "#CBD5E1" },
];

/** Listed types that the form does not show, and words used in custom types. */
const DOMAIN_KEYWORDS: [string, RegExp][] = [
  ["crisis", /fight|assault|weapon|threat|self-harm|suicid|sexual|anxi|depress|trauma|abuse|crisis|vap(e|ing)|violen/],
  ["academic", /academic|learning|study|course|dropout|cheat|plagiar|tard(y|i)|absen|\blate\b/],
  ["behavioural", /bull(y|ied)|defian|disrupt|truan|cutting|skip|vandal|theft|dishonest|language|gang|insubordinat|dress code|uniform|phone|loiter|gambl|disrespect|possession/],
  ["personal", /peer|family|self-esteem|adjust|grief|gender|social|substance|drug|alcohol|friend/],
];

export function getCategoryDomain(category: string): DomainInfo {
  const name = (category || "").trim().toLowerCase();
  const id =
    CASE_CATEGORIES.find((group) => group.cases.some((type) => type.toLowerCase() === name))?.id ??
    DOMAIN_KEYWORDS.find(([, pattern]) => pattern.test(name))?.[0];
  return CASE_DOMAINS.find((domain) => domain.id === id) ?? CASE_DOMAINS[CASE_DOMAINS.length - 1];
}
