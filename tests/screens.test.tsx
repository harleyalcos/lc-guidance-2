// @vitest-environment happy-dom
import { act } from "react";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createRoot, Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import IdleLock, { IDLE_LIMIT_MS } from "../src/components/IdleLock";
import RecoveryCodeCard from "../src/components/RecoveryCodeCard";
import { APP_GUIDE } from "../src/utils/aiGuide";
import { CASE_CATEGORIES, getCategoryDomain, smartCategorizeCase } from "../src/utils/caseCategorization";
import { capitalizeWords, gradeGroup, gradeLabel } from "../src/utils/caseText";
import { recentHistory } from "../src/utils/gemini";
import { filterReportCases } from "../src/reports/utils/reportCalculations";
import type { CaseRecord } from "../src/types";
import type { ReportConfig } from "../src/reports/types/reportTypes";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

describe("case categories", () => {
  it.each([
    ["Self Harm", "cutting wrist", "Self-harm & suicide risk"],
    ["Cutting", "seen cutting his wrist", "Self-harm & suicide risk"],
    ["Cutting", "left during math", "Cutting Classes"],
    ["Other", "found with a cut wrist after cutting wrist", "Self-harm & suicide risk"],
    ["Cutting Classes", "", "Cutting Classes"],
    ["Late", "", "Tardiness"],
    ["Vandalized a wall", "", "Vandalism / property damage"],
    ["Intimidated a classmate", "", "Threats & intimidation"],
    ["Sexually harassed", "", "Sexual harassment"],
  ])("files %s (%s) under %s", (type, notes, expected) => {
    expect(smartCategorizeCase(type, notes)).toBe(expected);
  });
  it("does not guess a category for an empty case", () => {
    expect(smartCategorizeCase("", "")).not.toBe("Bullying");
  });
  it("groups every listed type the same way as the new-case form", () => {
    for (const group of CASE_CATEGORIES) for (const type of group.cases) expect(getCategoryDomain(type).id).toBe(group.id);
    expect(getCategoryDomain("Tardiness").id).not.toBe("other");
  });
});

describe("grade levels", () => {
  it("keeps 1st, 2nd and 3rd as written", () => {
    expect(gradeLabel("2nd Year College")).toBe("2nd Year College");
    expect(capitalizeWords("juan (jun) dela cruz")).toBe("Juan (Jun) Dela Cruz");
  });
  it.each([["7", "Grade 7"], ["Grade 12", "Grade 12"], ["2nd Year College", "College"], ["College", "College"], ["", "Unspecified"]])(
    "counts %s as %s", (level, expected) => expect(gradeGroup(level)).toBe(expected),
  );
});

describe("reports", () => {
  it("lists cases from the oldest to the newest incident", () => {
    const base = { date_filed: "", level: "2nd Year College", students: "[]", progress: "Pending", sanction: "" };
    const cases = [{ ...base, id: 1, date: "2026-12-01" }, { ...base, id: 2, date: "2026-08-01" }] as unknown as CaseRecord[];
    const config = { scope: "specific", selectedGrade: "College", status: "all", startDate: "", endDate: "" } as ReportConfig;
    expect(filterReportCases(cases, config).map((item) => item.id)).toEqual([2, 1]);
  });
});

describe("Guidance AI", () => {
  it("only names buttons and pages that exist", () => {
    const read = (folder: string): string => readdirSync(folder, { withFileTypes: true })
      .map((entry) => (entry.isDirectory() ? read(join(folder, entry.name)) : readFileSync(join(folder, entry.name), "utf8"))).join("\n");
    const screens = read("src/pages") + read("src/components");
    const names = [...APP_GUIDE.matchAll(/\*\*(.+?)\*\*/g)].map((match) => match[1]);
    expect(names.length).toBeGreaterThan(30);
    expect(names.filter((name) => !screens.includes(name))).toEqual([]);
  });
  it("never starts the history with a database result", () => {
    const question = { role: "user" as const, parts: [{ text: "How many cases?" }] };
    const lookup = [{ role: "model" as const, parts: [{}] }, { role: "user" as const, parts: [{}] }];
    const history = recentHistory([question, ...lookup, ...lookup, ...lookup, ...lookup, ...lookup], 8);
    expect(history[0]).toBe(question);
    expect(history).toHaveLength(11);
  });
});

describe("screen lock and recovery code", () => {
  let root: Root;
  let host: HTMLDivElement;
  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    vi.mocked(invoke).mockReset().mockResolvedValue(true);
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.useRealTimers();
  });
  const lock = () => document.querySelector('[aria-label="Screen locked"]');

  it("locks after the idle limit, ends the session, and opens again with the PIN", async () => {
    act(() => root.render(<IdleLock />));
    act(() => { vi.advanceTimersByTime(IDLE_LIMIT_MS - 10_000); });
    act(() => { window.dispatchEvent(new Event("mousemove")); });
    act(() => { vi.advanceTimersByTime(IDLE_LIMIT_MS - 10_000); });
    expect(lock()).toBeNull();
    act(() => { vi.advanceTimersByTime(20_000); });
    expect(lock()).not.toBeNull();
    expect(invoke).toHaveBeenCalledWith("sign_out");

    const input = lock()!.querySelector("input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "246810");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { lock()!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    expect(invoke).toHaveBeenCalledWith("verify_pin", { pin: "246810" });
    expect(lock()).toBeNull();
  });

  it("locks on the first movement after the computer sleeps", () => {
    act(() => root.render(<IdleLock />));
    vi.setSystemTime(Date.now() + IDLE_LIMIT_MS + 1);
    act(() => { window.dispatchEvent(new Event("mousemove")); });
    expect(lock()).not.toBeNull();
  });

  it("asks for the recovery code to be written down before continuing", () => {
    const done = vi.fn();
    act(() => root.render(<RecoveryCodeCard code="7KQM-X2PA-9DHT-VWCE" onDone={done} />));
    const button = host.querySelector("button")!;
    expect(button.disabled).toBe(true);
    act(() => { host.querySelector<HTMLInputElement>("input")!.click(); });
    act(() => { button.click(); });
    expect(done).toHaveBeenCalledOnce();
  });
});
