import { PRESET_CASE_TYPES } from "./caseCategorization";
import type { CaseRecord } from "../types";

/**
 * Typing limits for form inputs. They are applied with `maxLength` only: never cut a
 * stored value to these lengths when saving, or older and imported records lose text.
 */
export const DESCRIPTION_LIMIT = 3000;
export const SANCTION_LIMIT = 250;
export const ADVISER_LIMIT = 50;
export const GRADE_LEVEL_LIMIT = 40;
export const SECTION_LIMIT = 60;
export const CASE_TYPE_LIMIT = 50;
export const CASE_TITLE_LIMIT = 80;

export const GRADE_LEVEL_OPTIONS = [
  "Grade 7", "Grade 8", "Grade 9", "Grade 10", "Grade 11", "Grade 12",
  "1st Year College", "2nd Year College", "3rd Year College", "4th Year College",
];

export const collapseSpaces = (value: string) => value.replace(/\s+/g, " ").trim();

const ROMAN_SUFFIX = /^(ii|iii|iv)\.?$/i;
/** Surname particles are kept as typed: both "dela Rosa" and "Dela Rosa" are correct. */
const PARTICLE = /^(de|del|dela|delas|delos|la|las|los|van|von|der)$/;

const capitalizeParts = (word: string) =>
  word
    .replace(/^([^\p{L}\d]*)(\p{L})/u, (_, lead: string, letter: string) => lead + letter.toUpperCase())
    .replace(/-(\p{L})/gu, (_, letter: string) => `-${letter.toUpperCase()}`)
    // O'Brien, but not Teacher'S
    .replace(/^(\p{L})(['’])(\p{L})/u, (_, first: string, mark: string, letter: string) => first + mark + letter.toUpperCase());

/**
 * Tidy the capitalization of a name without damaging one that was typed correctly
 * ("McDonald", "Reyes-Santos", "Juan III"). Only all-capitals text is lowered first.
 */
export const capitalizeWords = (value: string) => {
  const cleaned = collapseSpaces(value);
  const hasLower = /\p{Ll}/u.test(cleaned);
  const hasUpper = /\p{Lu}/u.test(cleaned);
  return cleaned
    .split(" ")
    .map((word) => {
      if (ROMAN_SUFFIX.test(word)) return word.toUpperCase();
      if (hasUpper && hasLower && PARTICLE.test(word)) return word;
      return capitalizeParts(hasLower ? word : word.toLowerCase());
    })
    .join(" ");
};

/** Use the standard spelling of a listed case type; otherwise keep the user's wording. */
export const normalizeCaseType = (value: string | undefined) => {
  const cleaned = collapseSpaces(value ?? "");
  const preset = PRESET_CASE_TYPES.find((type) => type.toLowerCase() === cleaned.toLowerCase());
  return preset ?? cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
};

export const normalizeMiddleInitial = (value: string | undefined) =>
  (value ?? "").replace(/\s+/g, "").toUpperCase();

export const normalizeGradeLevel = (value: string | undefined) => {
  const cleaned = collapseSpaces(value ?? "");
  const match = cleaned.match(/^(?:grade\s*)?(\d{1,2})$/i);
  if (match && Number(match[1]) >= 7 && Number(match[1]) <= 12) return `Grade ${Number(match[1])}`;
  return capitalizeWords(cleaned);
};

/** Groups used by charts and filters. All college years are counted together. */
export const GRADE_GROUPS = ["Grade 7", "Grade 8", "Grade 9", "Grade 10", "Grade 11", "Grade 12", "College"];

export const gradeGroup = (level: string | undefined) => {
  const normalized = normalizeGradeLevel(level);
  if (GRADE_GROUPS.includes(normalized)) return normalized;
  if (/college|tertiary|bachelor|\b(1st|2nd|3rd|4th|first|second|third|fourth) year\b|^b\.?[sa]\.?\b/i.test(normalized)) return "College";
  return "Unspecified";
};

/** "Grade 7" for a bare "7", and "2nd Year College" as is (never "Grade 2nd Year College"). */
export const gradeLabel = (value: string | undefined) => normalizeGradeLevel(value) || "—";

/** Stable case number. The year is when the case was filed, so it never changes later. */
export const caseNumber = (record: Pick<CaseRecord, "id" | "date" | "date_filed">) => {
  const year = /^\d{4}/.exec(record.date_filed || "")?.[0]
    ?? /^\d{4}/.exec(record.date || "")?.[0]
    ?? String(new Date().getFullYear());
  return `GC-${year}-${String(record.id).padStart(4, "0")}`;
};
