import { describe, expect, it } from "vitest";
import { normaliseDraft, normaliseTags, validateLog, validateMilestone, validateProject } from "../lib/validate";
import { nextProjectCode } from "../lib/projectCode";
import type { ProjectDraft } from "../types";

const draft = (over: Partial<ProjectDraft> = {}): ProjectDraft => ({
  code: "ACX-2026-001", title: "Chiller monitoring", description: "", client: "", type: "IoT", status: "lead",
  techTags: [], site: "", links: [], startDate: "", dueDate: "", ...over,
});
const never = () => false;

describe("nextProjectCode", () => {
  it("starts at 001", () => expect(nextProjectCode([], 2026)).toBe("ACX-2026-001"));
  it("uses max + 1 for the same year only, ignoring gaps and other formats", () => {
    expect(nextProjectCode(["ACX-2026-001", "ACX-2026-007", "ACX-2025-050", "ACX-SAMPLE-001", "acx-2026-003"], 2026)).toBe("ACX-2026-008");
  });
  it("grows past 999", () => expect(nextProjectCode(["ACX-2026-999"], 2026)).toBe("ACX-2026-1000"));
});

describe("normalise", () => {
  it("dedupes tags case-insensitively and trims", () => expect(normaliseTags([" MQTT ", "mqtt", "", "OPC  UA"])).toEqual(["MQTT", "OPC UA"]));
  it("drops blank link rows and fills a missing label", () => {
    const d = normaliseDraft(draft({ links: [{ label: "", url: "" }, { label: "", url: "https://example.com/a" }], code: " acx-2026-001 " }));
    expect(d.links).toEqual([{ label: "example.com/a", url: "https://example.com/a" }]);
    expect(d.code).toBe("ACX-2026-001");
  });
});

describe("validateProject", () => {
  it("accepts a minimal draft", () => expect(validateProject(normaliseDraft(draft()), never)).toEqual({}));
  it("requires a title", () => expect(validateProject(normaliseDraft(draft({ title: "  " })), never).title).toBeDefined());
  it("rejects a taken code", () => expect(validateProject(draft(), () => true).code).toMatch(/already used/));
  it("rejects a malformed code", () => expect(validateProject(draft({ code: "A B" }), never).code).toBeDefined());
  it("rejects due before start", () => expect(validateProject(draft({ startDate: "2026-12-10", dueDate: "2026-12-01" }), never).dueDate).toMatch(/before/));
  it("rejects impossible dates", () => expect(validateProject(draft({ dueDate: "2026-13-40" }), never).dueDate).toBeDefined());
  it("rejects non-http links", () => {
    const e = validateProject(draft({ links: [{ label: "x", url: "javascript:alert(1)" }] }), never);
    expect(e.link0).toMatch(/http/);
  });
});

describe("milestone and log rules", () => {
  it("milestone needs a title", () => expect(validateMilestone(" ", "").title).toBeDefined());
  it("milestone date optional", () => expect(validateMilestone("Survey", "")).toEqual({}));
  it("log needs note and date", () => {
    expect(validateLog("", "2026-11-25").note).toBeDefined();
    expect(validateLog("ok", "").date).toBeDefined();
  });
});
