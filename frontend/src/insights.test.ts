import { describe, expect, it } from "vitest";
import {
  analyzeStream, campaignAnalytics, evaluateAlertRule, parseImportedStreams,
  parseStreams, planStreamImport, serializeStreams, streamsToCsv,
  streamsToIcs, streamsToMarkdown,
  type SavedStream,
} from "./insights";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 14);
const stream = (patch: Partial<SavedStream> = {}): SavedStream => ({
  id: "s1", label: "Cohort, one", totalLovelace: 98_000_000n, claimedLovelace: 10_000_000n,
  startMs: NOW - 15 * DAY, endMs: NOW + 15 * DAY, recoveryMs: NOW + 22 * DAY, ...patch,
});

describe("insights", () => {
  it("analyzes a half vested stream", () => {
    const a = analyzeStream(stream(), NOW);
    expect(a.vested).toBe(49_000_000n);
    expect(a.claimable).toBe(39_000_000n);
    expect(a.percentVested).toBe(50);
    expect(a.status).toBe("vesting");
    expect(a.nextMilestone?.percent).toBe(75);
  });
  it("flags recovery soon and recovery open", () => {
    expect(analyzeStream(stream({ recoveryMs: NOW + 3 * DAY }), NOW).alerts[0].code).toBe("recovery-soon");
    const open = analyzeStream(stream({ startMs: NOW - 40 * DAY, endMs: NOW - 10 * DAY, recoveryMs: NOW - DAY }), NOW);
    expect(open.status).toBe("recovery-open");
    expect(open.alerts[0].code).toBe("recovery-open");
  });
  it("aggregates and evaluates alert rules", () => {
    const analytics = campaignAnalytics([stream(), stream({ id: "s2", label: "Two" })], NOW);
    expect(analytics.claimable).toBe(78_000_000n);
    expect(analytics.counts.vesting).toBe(2);
    expect(evaluateAlertRule(analytics, { claimableThresholdLovelace: 50_000_000n, recoveryWithinDays: 30 }).length).toBe(3);
    expect(evaluateAlertRule(analytics, { claimableThresholdLovelace: 90_000_000n, recoveryWithinDays: 7 }).length).toBe(0);
  });
  it("exports csv, markdown and calendar alerts", () => {
    const analytics = campaignAnalytics([stream()], NOW);
    expect(streamsToCsv(analytics)).toContain('"Cohort, one"');
    expect(streamsToMarkdown(analytics, NOW)).toContain("Claimable now: 39 ADA");
    const ics = streamsToIcs([stream()], NOW);
    expect(ics).toContain("recovery opens");
    expect(ics).toContain("TRIGGER:-P1D");
  });
  it("round trips saved streams and rejects bad imports", () => {
    expect(parseStreams(serializeStreams([stream()]))[0].totalLovelace).toBe(98_000_000n);
    expect(() => parseStreams("{}")).toThrow();
    expect(() => parseStreams(JSON.stringify([{ label: "x", totalLovelace: "5", claimedLovelace: "9", startMs: 1, endMs: 2, recoveryMs: 3 }]))).toThrow();
  });
  it("rejects empty and malformed backups without touching saved streams", () => {
    expect(() => parseImportedStreams("[]")).toThrow("no saved streams");
    expect(() => parseImportedStreams("not json")).toThrow("not valid JSON");
    expect(() => parseImportedStreams("[null]")).toThrow("not a saved stream");
    const mixed = JSON.stringify([
      JSON.parse(serializeStreams([stream()]))[0],
      { label: "bad", totalLovelace: "lots", claimedLovelace: "0", startMs: 1, endMs: 2, recoveryMs: 3 },
    ]);
    expect(() => parseImportedStreams(mixed)).toThrow("Stream 2 has invalid amounts");
    // The stored list may still be empty, that round trip stays valid.
    expect(parseStreams("[]")).toEqual([]);
  });
  it("plans merge and replace, skipping duplicates", () => {
    const existing = [stream(), stream({ id: "demo-cohort", demo: true })];
    const imported = [stream(), stream({ id: "s2", label: "Two" }), stream({ id: "s2", label: "Two again" })];
    const plan = planStreamImport(existing, imported);
    expect(plan.merge.map((s) => s.id)).toEqual(["s1", "s2"]);
    expect(plan.replace.map((s) => s.id)).toEqual(["s1", "s2"]);
    expect(plan.addedCount).toBe(1);
    expect(plan.duplicateCount).toBe(2);
    const fresh = planStreamImport([stream({ id: "demo-cohort", demo: true })], [stream({ id: "s9" })]);
    expect(fresh.merge.map((s) => s.id)).toEqual(["s9"]);
    expect(fresh.addedCount).toBe(1);
    expect(fresh.duplicateCount).toBe(0);
  });
  it("handles claimed out and not started", () => {
    expect(analyzeStream(stream({ claimedLovelace: 98_000_000n }), NOW).status).toBe("claimed-out");
    expect(analyzeStream(stream({ startMs: NOW + DAY, endMs: NOW + 31 * DAY, recoveryMs: NOW + 38 * DAY }), NOW).claimable).toBe(0n);
  });
});
