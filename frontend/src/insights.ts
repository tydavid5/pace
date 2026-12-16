// Campaign insights: pure analytics over saved streams. No chain reads,
// no transaction building. Everything here is derived from the numbers a
// person saved, so it can be tested without a wallet and never moves funds.
import { formatAda, vestedQuantity } from "./vesting";

export type SavedStream = {
  id: string;
  label: string;
  totalLovelace: bigint;
  claimedLovelace: bigint;
  startMs: number;
  endMs: number;
  recoveryMs: number;
  txHash?: string;
  outputIndex?: number;
  beneficiary?: string;
  locker?: string;
  demo?: boolean;
};

export type StreamStatus =
  | "not-started"
  | "vesting"
  | "fully-vested"
  | "recovery-open"
  | "claimed-out";

export type StreamAlert = {
  code: "recovery-soon" | "recovery-open" | "fully-vested-unclaimed" | "claimable";
  text: string;
};

export type StreamAnalysis = {
  stream: SavedStream;
  vested: bigint;
  claimable: bigint;
  stillLocked: bigint;
  unclaimed: bigint;
  percentVested: number;
  status: StreamStatus;
  dailyRateLovelace: bigint;
  daysToEnd: number;
  daysToRecovery: number;
  nextMilestone: { percent: number; atMs: number; amount: bigint } | null;
  alerts: StreamAlert[];
};

const DAY_MS = 24 * 60 * 60 * 1000;
export const RECOVERY_SOON_DAYS = 7;

export function analyzeStream(stream: SavedStream, nowMs: number): StreamAnalysis {
  const vested = vestedQuantity(stream.totalLovelace, stream.startMs, stream.endMs, nowMs);
  const claimable = vested > stream.claimedLovelace ? vested - stream.claimedLovelace : 0n;
  const unclaimed = stream.totalLovelace > stream.claimedLovelace
    ? stream.totalLovelace - stream.claimedLovelace : 0n;
  const percentVested = stream.totalLovelace > 0n
    ? Number((vested * 1000n) / stream.totalLovelace) / 10 : 0;
  const durationDays = Math.max(1, Math.round((stream.endMs - stream.startMs) / DAY_MS));
  const status: StreamStatus =
    unclaimed === 0n ? "claimed-out"
    : nowMs >= stream.recoveryMs ? "recovery-open"
    : nowMs >= stream.endMs ? "fully-vested"
    : nowMs < stream.startMs ? "not-started"
    : "vesting";
  let nextMilestone: StreamAnalysis["nextMilestone"] = null;
  for (const percent of [25, 50, 75, 100]) {
    const atMs = stream.startMs + ((stream.endMs - stream.startMs) * percent) / 100;
    if (atMs > nowMs) {
      nextMilestone = { percent, atMs, amount: (stream.totalLovelace * BigInt(percent)) / 100n };
      break;
    }
  }
  const daysToRecovery = Math.ceil((stream.recoveryMs - nowMs) / DAY_MS);
  const alerts: StreamAlert[] = [];
  if (status === "recovery-open" && unclaimed > 0n)
    alerts.push({ code: "recovery-open", text: "Recovery is open and rewards are still unclaimed." });
  else if (unclaimed > 0n && daysToRecovery <= RECOVERY_SOON_DAYS && daysToRecovery > 0)
    alerts.push({ code: "recovery-soon", text: `Recovery opens in ${daysToRecovery} day${daysToRecovery === 1 ? "" : "s"} with rewards still unclaimed.` });
  if (status === "fully-vested" && claimable > 0n)
    alerts.push({ code: "fully-vested-unclaimed", text: "Fully vested. Everything left can be claimed now." });
  else if (claimable > 0n && status === "vesting")
    alerts.push({ code: "claimable", text: `${formatAda(claimable)} ADA is claimable now.` });
  return {
    stream, vested, claimable, stillLocked: stream.totalLovelace - vested,
    unclaimed, percentVested, status,
    dailyRateLovelace: stream.totalLovelace / BigInt(durationDays),
    daysToEnd: Math.ceil((stream.endMs - nowMs) / DAY_MS),
    daysToRecovery, nextMilestone, alerts,
  };
}

export type CampaignAnalytics = {
  analyses: StreamAnalysis[];
  total: bigint; claimed: bigint; claimable: bigint; locked: bigint; unclaimed: bigint;
  counts: Record<StreamStatus, number>;
  atRisk: StreamAnalysis[];
  firingAlerts: StreamAlert[];
};

export function campaignAnalytics(streams: SavedStream[], nowMs: number): CampaignAnalytics {
  const analyses = streams.map((s) => analyzeStream(s, nowMs));
  const sum = (pick: (a: StreamAnalysis) => bigint) =>
    analyses.reduce((acc, a) => acc + pick(a), 0n);
  const counts: Record<StreamStatus, number> = {
    "not-started": 0, vesting: 0, "fully-vested": 0, "recovery-open": 0, "claimed-out": 0,
  };
  for (const a of analyses) counts[a.status] += 1;
  return {
    analyses,
    total: sum((a) => a.stream.totalLovelace),
    claimed: sum((a) => a.stream.claimedLovelace),
    claimable: sum((a) => a.claimable),
    locked: sum((a) => a.stillLocked),
    unclaimed: sum((a) => a.unclaimed),
    counts,
    atRisk: analyses.filter((a) => a.alerts.some((x) => x.code === "recovery-soon" || x.code === "recovery-open")),
    firingAlerts: analyses.flatMap((a) => a.alerts),
  };
}

export type AlertRule = { claimableThresholdLovelace: bigint; recoveryWithinDays: number };

export function evaluateAlertRule(analytics: CampaignAnalytics, rule: AlertRule): string[] {
  const fired: string[] = [];
  if (rule.claimableThresholdLovelace > 0n && analytics.claimable >= rule.claimableThresholdLovelace)
    fired.push(`Claimable total ${formatAda(analytics.claimable)} ADA reached your ${formatAda(rule.claimableThresholdLovelace)} ADA alert.`);
  for (const a of analytics.analyses) {
    if (a.unclaimed > 0n && a.daysToRecovery <= rule.recoveryWithinDays)
      fired.push(a.daysToRecovery <= 0
        ? `${a.stream.label}: recovery is open with ${formatAda(a.unclaimed)} ADA unclaimed.`
        : `${a.stream.label}: recovery opens in ${a.daysToRecovery} days with ${formatAda(a.unclaimed)} ADA unclaimed.`);
  }
  return fired;
}

const csvCell = (value: string) => `"${value.replace(/"/g, '""')}"`;
const iso = (ms: number) => new Date(ms).toISOString();

export function streamsToCsv(analytics: CampaignAnalytics): string {
  const head = ["label","status","total_ada","claimed_ada","vested_ada","claimable_ada","still_locked_ada","percent_vested","start","end","recovery","tx_hash","output_index"];
  const rows = analytics.analyses.map((a) => [
    a.stream.label, a.status, formatAda(a.stream.totalLovelace), formatAda(a.stream.claimedLovelace),
    formatAda(a.vested), formatAda(a.claimable), formatAda(a.stillLocked),
    a.percentVested.toFixed(1), iso(a.stream.startMs), iso(a.stream.endMs), iso(a.stream.recoveryMs),
    a.stream.txHash ?? "", a.stream.outputIndex === undefined ? "" : String(a.stream.outputIndex),
  ].map(csvCell).join(","));
  return [head.join(","), ...rows].join("\n") + "\n";
}

export function streamsToMarkdown(analytics: CampaignAnalytics, nowMs: number): string {
  const lines = [
    "# Pace campaign report", "",
    `Generated ${iso(nowMs)}. Saved-stream figures, not a chain read.`, "",
    `- Streams: ${analytics.analyses.length}`,
    `- Total: ${formatAda(analytics.total)} ADA`,
    `- Claimed: ${formatAda(analytics.claimed)} ADA`,
    `- Claimable now: ${formatAda(analytics.claimable)} ADA`,
    `- Still locked: ${formatAda(analytics.locked)} ADA`, "",
    "| Stream | Status | Total ADA | Claimable ADA | Vested | Recovery |",
    "|---|---|---:|---:|---:|---|",
    ...analytics.analyses.map((a) =>
      `| ${a.stream.label.replace(/\|/g, "\\|")} | ${a.status} | ${formatAda(a.stream.totalLovelace)} | ${formatAda(a.claimable)} | ${a.percentVested.toFixed(1)}% | ${iso(a.stream.recoveryMs).slice(0, 10)} |`),
    "",
  ];
  if (analytics.firingAlerts.length > 0) {
    lines.push("## Alerts", "", ...analytics.firingAlerts.map((x) => `- ${x.text}`), "");
  }
  return lines.join("\n");
}

const icsDate = (ms: number) => iso(ms).replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const icsText = (value: string) => value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");

export function streamsToIcs(streams: SavedStream[], nowMs: number): string {
  const events: string[] = [];
  for (const s of streams) {
    const marks: Array<[string, number]> = [
      [`${s.label}: 50 percent vested`, s.startMs + (s.endMs - s.startMs) / 2],
      [`${s.label}: fully vested`, s.endMs],
      [`${s.label}: recovery opens`, s.recoveryMs],
    ];
    for (const [summary, atMs] of marks) {
      if (atMs <= nowMs) continue;
      events.push([
        "BEGIN:VEVENT",
        `UID:${s.id}-${Math.round(atMs)}@pace`,
        `DTSTAMP:${icsDate(nowMs)}`,
        `DTSTART:${icsDate(atMs)}`,
        `SUMMARY:${icsText(summary)}`,
        `DESCRIPTION:${icsText(`Pace stream ${s.label}. Total ${formatAda(s.totalLovelace)} ADA. Claim what has unlocked, or recover unclaimed after the recovery date.`)}`,
        "BEGIN:VALARM", "TRIGGER:-P1D", "ACTION:DISPLAY",
        `DESCRIPTION:${icsText(summary)}`, "END:VALARM", "END:VEVENT",
      ].join("\r\n"));
    }
  }
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Pace//Campaign alerts//EN", ...events, "END:VCALENDAR"].join("\r\n") + "\r\n";
}

export function serializeStreams(streams: SavedStream[]): string {
  return JSON.stringify(streams.map((s) => ({
    ...s, totalLovelace: s.totalLovelace.toString(), claimedLovelace: s.claimedLovelace.toString(),
  })), null, 2);
}

export function parseStreams(json: string): SavedStream[] {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error("That file is not valid JSON, so nothing was imported.");
  }
  if (!Array.isArray(raw)) throw new Error("Expected a JSON list of saved streams.");
  return raw.map((item, index) => {
    if (typeof item !== "object" || item === null || Array.isArray(item))
      throw new Error(`Stream ${index + 1} is not a saved stream, so nothing was imported.`);
    const s = item as Record<string, unknown>;
    let total: bigint, claimed: bigint;
    try {
      total = BigInt(String(s.totalLovelace ?? ""));
      claimed = BigInt(String(s.claimedLovelace ?? "0"));
    } catch {
      throw new Error(`Stream ${index + 1} has invalid amounts, so nothing was imported.`);
    }
    const startMs = Number(s.startMs), endMs = Number(s.endMs), recoveryMs = Number(s.recoveryMs);
    if (typeof s.label !== "string" || !s.label.trim()) throw new Error(`Stream ${index + 1} needs a label.`);
    if (total <= 0n || claimed < 0n || claimed > total) throw new Error(`Stream ${index + 1} has invalid amounts.`);
    if (![startMs, endMs, recoveryMs].every(Number.isFinite) || !(startMs < endMs && endMs < recoveryMs))
      throw new Error(`Stream ${index + 1} dates must run start, then end, then recovery.`);
    return {
      id: typeof s.id === "string" && s.id ? s.id : `imported-${index + 1}`,
      label: s.label, totalLovelace: total, claimedLovelace: claimed,
      startMs, endMs, recoveryMs,
      txHash: typeof s.txHash === "string" ? s.txHash : undefined,
      outputIndex: typeof s.outputIndex === "number" ? s.outputIndex : undefined,
      beneficiary: typeof s.beneficiary === "string" ? s.beneficiary : undefined,
      locker: typeof s.locker === "string" ? s.locker : undefined,
      demo: s.demo === true,
    };
  });
}

// Importing a backup must never silently replace what is already saved.
// parseImportedStreams validates the whole file before anything changes,
// so one bad item rejects the import and leaves saved streams untouched.
// An empty backup is rejected too, since importing it used to wipe the
// list. planStreamImport then works out both choices up front, merge and
// replace, and the caller only applies one after the person confirms.
export function parseImportedStreams(json: string): SavedStream[] {
  const imported = parseStreams(json);
  if (imported.length === 0)
    throw new Error("That backup has no saved streams in it, so nothing was changed.");
  return imported;
}

export type ImportPlan = {
  merge: SavedStream[];
  replace: SavedStream[];
  addedCount: number;
  duplicateCount: number;
};

export function planStreamImport(existing: SavedStream[], imported: SavedStream[]): ImportPlan {
  const seen = new Set<string>();
  const deduped = imported.filter((s) => {
    if (seen.has(s.id)) return false;
    seen.add(s.id);
    return true;
  });
  const saved = existing.filter((s) => !s.demo);
  const savedIds = new Set(saved.map((s) => s.id));
  const fresh = deduped.filter((s) => !savedIds.has(s.id));
  return {
    merge: [...saved, ...fresh],
    replace: deduped,
    addedCount: fresh.length,
    duplicateCount: imported.length - fresh.length,
  };
}
