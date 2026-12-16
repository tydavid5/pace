import { useEffect, useMemo, useState } from "react";
import {
  campaignAnalytics, evaluateAlertRule, parseImportedStreams, parseStreams,
  planStreamImport, serializeStreams,
  streamsToCsv, streamsToIcs, streamsToMarkdown, type SavedStream,
} from "./insights";
import { formatAdaWithUnit, parseAdaToLovelace } from "./vesting";

const DAY_MS = 24 * 60 * 60 * 1000;
const STREAMS_KEY = "pace.savedStreams.v1";
const CHECKLIST_KEY = "pace.onboarding.v1";

function toLocalInputValue(ms: number): string {
  const d = new Date(ms);
  const pad = (v: number) => String(v).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function demoStream(): SavedStream {
  const now = Date.now();
  return {
    id: "demo-cohort", label: "Demo cohort stream", demo: true,
    totalLovelace: 1200n * 1_000_000n, claimedLovelace: 180n * 1_000_000n,
    startMs: now - 20 * DAY_MS, endMs: now + 40 * DAY_MS, recoveryMs: now + 47 * DAY_MS,
  };
}
function loadStreams(): SavedStream[] {
  try {
    const raw = window.localStorage.getItem(STREAMS_KEY);
    if (raw) return parseStreams(raw);
  } catch { /* fall through to demo */ }
  return [demoStream()];
}

const CHECKLIST = [
  { id: "wallet", label: "Connect a preprod wallet", href: "#top" },
  { id: "campaign", label: "Create a campaign and lock it", href: "#create" },
  { id: "save", label: "Save each stream here with its lock hash", href: "#insights" },
  { id: "alerts", label: "Set a claimable and recovery alert", href: "#insights" },
  { id: "export", label: "Export the report for your team", href: "#insights" },
];

export default function Insights() {
  const [streams, setStreams] = useState<SavedStream[]>(loadStreams);
  const [label, setLabel] = useState("");
  const [total, setTotal] = useState("");
  const [claimed, setClaimed] = useState("0");
  const [txHash, setTxHash] = useState("");
  const [outputIndex, setOutputIndex] = useState("0");
  const [start, setStart] = useState(() => toLocalInputValue(Date.now() - 30 * DAY_MS));
  const [end, setEnd] = useState(() => toLocalInputValue(Date.now() + 30 * DAY_MS));
  const [recovery, setRecovery] = useState(() => toLocalInputValue(Date.now() + 37 * DAY_MS));
  const [threshold, setThreshold] = useState("100");
  const [recoveryDays, setRecoveryDays] = useState("7");
  const [pendingImport, setPendingImport] = useState<{ streams: SavedStream[]; fileName: string } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string[]>(() => {
    try { return JSON.parse(window.localStorage.getItem(CHECKLIST_KEY) ?? "[]") as string[]; }
    catch { return []; }
  });
  const now = Date.now();
  const analytics = useMemo(() => campaignAnalytics(streams, now), [streams, now]);
  const thresholdLovelace = parseAdaToLovelace(threshold) ?? 0n;
  const fired = evaluateAlertRule(analytics, {
    claimableThresholdLovelace: thresholdLovelace,
    recoveryWithinDays: Math.max(0, Number(recoveryDays) || 0),
  });

  useEffect(() => {
    try { window.localStorage.setItem(STREAMS_KEY, serializeStreams(streams)); } catch { /* storage blocked */ }
  }, [streams]);
  useEffect(() => {
    try { window.localStorage.setItem(CHECKLIST_KEY, JSON.stringify(done)); } catch { /* storage blocked */ }
  }, [done]);

  const addStream = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null); setMessage(null);
    const totalLovelace = parseAdaToLovelace(total);
    const claimedLovelace = parseAdaToLovelace(claimed);
    const startMs = Date.parse(start), endMs = Date.parse(end), recoveryMs = Date.parse(recovery);
    if (!label.trim()) return setError("Give the stream a label.");
    if (totalLovelace === null || totalLovelace <= 0n) return setError("Enter the stream total in ADA.");
    if (claimedLovelace === null || claimedLovelace > totalLovelace) return setError("Already claimed must be between zero and the total.");
    if (!(startMs < endMs && endMs < recoveryMs)) return setError("Dates must run start, then end, then recovery.");
    if (txHash.trim() && !/^[0-9a-fA-F]{64}$/.test(txHash.trim())) return setError("Lock hash must be 64 hex characters, or leave it blank.");
    setStreams((prev) => [...prev.filter((s) => !s.demo), {
      id: `stream-${Date.now()}`, label: label.trim(), totalLovelace, claimedLovelace,
      startMs, endMs, recoveryMs, txHash: txHash.trim() || undefined,
      outputIndex: Number(outputIndex) || 0,
    }]);
    setLabel(""); setTotal(""); setTxHash("");
    setMessage("Stream saved in this browser. Analytics, alerts and exports now include it.");
  };

  // Importing only stages the backup. Nothing is saved, and nothing is
  // replaced, until the person picks merge or replace below. Cancelling
  // leaves the saved streams exactly as they were.
  const importFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const imported = parseImportedStreams(await file.text());
      setPendingImport({ streams: imported, fileName: file.name });
      setError(null); setMessage(null);
    } catch (e) {
      setPendingImport(null);
      setError(e instanceof Error ? e.message : "That file could not be imported. Your saved streams were not changed.");
    }
  };

  const confirmImport = (mode: "merge" | "replace") => {
    if (!pendingImport) return;
    const plan = planStreamImport(streams, pendingImport.streams);
    setStreams(mode === "merge" ? plan.merge : plan.replace);
    setPendingImport(null);
    setError(null);
    const skipped = plan.duplicateCount > 0
      ? ` ${plan.duplicateCount} duplicate${plan.duplicateCount === 1 ? " was" : "s were"} skipped.`
      : "";
    setMessage(mode === "merge"
      ? `Merged the backup. ${plan.addedCount} new stream${plan.addedCount === 1 ? "" : "s"} added, your saved streams kept.${skipped}`
      : `Replaced your saved streams with the ${plan.replace.length} from the backup.${skipped}`);
  };

  const cancelImport = () => {
    setPendingImport(null);
    setMessage("Import cancelled. Your saved streams were not changed.");
  };

  const useInClaimPanel = (s: SavedStream) => {
    window.dispatchEvent(new CustomEvent("pace:prefill-stream", { detail: {
      txHash: s.txHash ?? "", outputIndex: String(s.outputIndex ?? 0),
      total: String(Number(s.totalLovelace) / 1_000_000),
      alreadyClaimed: String(Number(s.claimedLovelace) / 1_000_000),
      start: toLocalInputValue(s.startMs), end: toLocalInputValue(s.endMs),
      recovery: toLocalInputValue(s.recoveryMs),
    } }));
    document.getElementById("claim")?.scrollIntoView({ behavior: "smooth" });
  };

  const notify = async () => {
    if (!("Notification" in window)) return setError("This browser does not support notifications.");
    const permission = await Notification.requestPermission();
    if (permission !== "granted") return setError("Notifications were not allowed. Alerts still show on this page.");
    new Notification("Pace alerts on", { body: fired[0] ?? "No Pace alert is firing right now." });
    setMessage("Browser notifications allowed for Pace alerts on this device.");
  };

  return (
    <section id="insights" className="section">
      <div className="sectionHead">
        <div>
          <p className="eyebrow"><span>04</span> Campaign insights</p>
          <h2>Know what is claimable, and what is at risk</h2>
        </div>
        <span className="badge badgeDemo">Saved in this browser</span>
      </div>
      <p className="muted sectionIntro">
        Save the streams from a locked campaign once. Pace works out what has
        vested, what can be claimed today, which recovery dates are close,
        and gives you a report and calendar alerts to share. Figures come
        from what you saved, not a chain read, and nothing here moves funds.
      </p>

      {analytics.atRisk.length > 0 && (
        <p className="alert alertWarn feedback" role="alert">
          {analytics.atRisk.length} stream{analytics.atRisk.length === 1 ? "" : "s"} need attention:
          recovery is open or close with rewards still unclaimed.
        </p>
      )}

      <div className="insightStats" aria-label="Campaign totals">
        {[
          ["Streams", String(streams.length)],
          ["Total saved", formatAdaWithUnit(analytics.total)],
          ["Claimable now", formatAdaWithUnit(analytics.claimable)],
          ["Still locked", formatAdaWithUnit(analytics.locked)],
          ["Already claimed", formatAdaWithUnit(analytics.claimed)],
          ["Vesting now", String(analytics.counts.vesting)],
        ].map(([k, v]) => (
          <div key={k}><span className="metaLabel">{k}</span><strong>{v}</strong></div>
        ))}
      </div>

      <div className="insightGrid">
        <div className="card">
          <h3>Your streams</h3>
          {analytics.analyses.map((a) => (
            <article key={a.stream.id} className="streamRow">
              <div className="streamRowHead">
                <strong>{a.stream.label}{a.stream.demo ? " (demo)" : ""}</strong>
                <span className={`badge ${a.status === "recovery-open" ? "badgeWarn" : "badgeOk"}`}>{a.status.replace(/-/g, " ")}</span>
              </div>
              <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100}
                aria-valuenow={Math.round(a.percentVested)} aria-label={`${a.stream.label} percent vested`}>
                <div className="progressFill" style={{ width: `${a.percentVested}%` }} />
              </div>
              <p className="hint">
                {a.percentVested.toFixed(1)} percent vested. Claimable {formatAdaWithUnit(a.claimable)}.
                Unlocks about {formatAdaWithUnit(a.dailyRateLovelace)} a day.
                {a.nextMilestone ? ` Next milestone ${a.nextMilestone.percent} percent on ${formatDate(a.nextMilestone.atMs)}.` : ""}
                {" "}Recovery {a.daysToRecovery <= 0 ? "is open" : `in ${a.daysToRecovery} days`} ({formatDate(a.stream.recoveryMs)}).
              </p>
              {a.alerts.map((alert) => <p key={alert.code} className="hint alertText">{alert.text}</p>)}
              <div className="buttonRow">
                <button type="button" className="buttonGhost" onClick={() => useInClaimPanel(a.stream)}>
                  Use in claim panel
                </button>
                <button type="button" className="linkButton"
                  onClick={() => setStreams((prev) => prev.filter((s) => s.id !== a.stream.id))}>
                  Remove
                </button>
              </div>
            </article>
          ))}
          {streams.length === 0 && <p className="muted">No saved streams yet. Add one from a locked campaign.</p>}
        </div>

        <div className="insightSide">
          <form className="card formCard" onSubmit={addStream} noValidate>
            <h3>Save a stream</h3>
            <label htmlFor="insightLabel">Label</label>
            <input id="insightLabel" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Community rewards, cohort one" />
            <div className="fieldGrid">
              <div><label htmlFor="insightTotal">Total in ADA</label>
                <input id="insightTotal" inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} placeholder="98" /></div>
              <div><label htmlFor="insightClaimed">Already claimed in ADA</label>
                <input id="insightClaimed" inputMode="decimal" value={claimed} onChange={(e) => setClaimed(e.target.value)} /></div>
            </div>
            <label htmlFor="insightTx">Lock transaction hash (optional)</label>
            <input id="insightTx" value={txHash} onChange={(e) => setTxHash(e.target.value)} placeholder="64 hex characters" spellCheck={false} />
            <label htmlFor="insightIndex">Output index</label>
            <input id="insightIndex" inputMode="numeric" value={outputIndex} onChange={(e) => setOutputIndex(e.target.value)} />
            <div className="fieldGrid">
              <div><label htmlFor="insightStart">Start</label><input id="insightStart" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} /></div>
              <div><label htmlFor="insightEnd">End</label><input id="insightEnd" type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} /></div>
              <div><label htmlFor="insightRecovery">Recovery</label><input id="insightRecovery" type="datetime-local" value={recovery} onChange={(e) => setRecovery(e.target.value)} /></div>
            </div>
            <button type="submit" className="buttonPrimary">Save stream</button>
          </form>

          <div className="card">
            <h3>Alerts and export</h3>
            <div className="fieldGrid">
              <div><label htmlFor="alertThreshold">Alert at claimable ADA</label>
                <input id="alertThreshold" inputMode="decimal" value={threshold} onChange={(e) => setThreshold(e.target.value)} /></div>
              <div><label htmlFor="alertDays">Recovery within days</label>
                <input id="alertDays" inputMode="numeric" value={recoveryDays} onChange={(e) => setRecoveryDays(e.target.value)} /></div>
            </div>
            {fired.length > 0
              ? fired.map((text) => <p key={text} className="alert alertWarn feedback" role="alert">{text}</p>)
              : <p className="hint">No alert is firing with these settings.</p>}
            <div className="buttonRow">
              <button type="button" className="buttonGhost" onClick={() => download("pace-campaign.csv", streamsToCsv(analytics), "text/csv")}>Export CSV</button>
              <button type="button" className="buttonGhost" onClick={() => download("pace-campaign-report.md", streamsToMarkdown(analytics, now), "text/markdown")}>Export report</button>
              <button type="button" className="buttonGhost" onClick={() => download("pace-alerts.ics", streamsToIcs(streams, now), "text/calendar")}>Calendar alerts</button>
              <button type="button" className="buttonGhost" onClick={() => download("pace-streams.json", serializeStreams(streams), "application/json")}>Backup JSON</button>
              <button type="button" className="buttonGhost" onClick={notify}>Browser notifications</button>
            </div>
            <label htmlFor="importStreams">Import a Pace backup</label>
            <input id="importStreams" type="file" accept="application/json"
              onChange={(e) => { void importFile(e.target.files?.[0]); e.target.value = ""; }} />
            {pendingImport && (
              <div className="alert alertWarn feedback" role="alertdialog" aria-label="Confirm import">
                <p>
                  {pendingImport.fileName} has {pendingImport.streams.length} saved
                  stream{pendingImport.streams.length === 1 ? "" : "s"}. You currently
                  have {streams.filter((s) => !s.demo).length} saved. Nothing has
                  changed yet. Merge keeps yours and adds the new ones, skipping
                  duplicates. Replace removes yours and uses only the backup.
                </p>
                <div className="buttonRow">
                  <button type="button" className="buttonPrimary" onClick={() => confirmImport("merge")}>
                    Merge, keep mine
                  </button>
                  <button type="button" className="buttonGhost" onClick={() => confirmImport("replace")}>
                    Replace all
                  </button>
                  <button type="button" className="linkButton" onClick={cancelImport}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="card">
            <h3>Getting started</h3>
            <p className="hint">{done.length} of {CHECKLIST.length} done. Progress stays in this browser.</p>
            <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={CHECKLIST.length} aria-valuenow={done.length} aria-label="Onboarding progress">
              <div className="progressFill" style={{ width: `${(done.length / CHECKLIST.length) * 100}%` }} />
            </div>
            {CHECKLIST.map((item) => (
              <label key={item.id} className="checkRow">
                <input type="checkbox" checked={done.includes(item.id)}
                  onChange={(e) => setDone((prev) => e.target.checked ? [...prev, item.id] : prev.filter((x) => x !== item.id))} />
                <span>{item.label}</span>
                <a href={item.href}>Open</a>
              </label>
            ))}
          </div>
        </div>
      </div>
      {error && <p className="alert alertError feedback" role="alert">{error}</p>}
      {message && <p className="alert alertSuccess feedback" role="status">{message}</p>}
    </section>
  );
}
