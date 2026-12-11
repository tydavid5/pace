// Local copy of the linear vesting rule. The off-chain package is being
// built in parallel, so the frontend does not import from it yet. Keep this
// in step with the off-chain vestedQuantity helper when the two are wired
// together: nothing before the start, everything at or after the end, and
// a floored straight line in between.

export function vestedQuantity(
  totalLovelace: bigint,
  startMs: number,
  endMs: number,
  nowMs: number,
): bigint {
  if (totalLovelace <= 0n || endMs <= startMs) return 0n;
  if (nowMs <= startMs) return 0n;
  if (nowMs >= endMs) return totalLovelace;
  const elapsed = BigInt(Math.floor(nowMs - startMs));
  const duration = BigInt(Math.floor(endMs - startMs));
  return (totalLovelace * elapsed) / duration;
}

export const LOVELACE_PER_ADA = 1_000_000n;

export function parseAdaToLovelace(value: string): bigint | null {
  const trimmed = value.trim();
  if (!/^\d+(\.\d{1,6})?$/.test(trimmed)) return null;
  const [whole, fraction = ""] = trimmed.split(".");
  const padded = (fraction + "000000").slice(0, 6);
  return BigInt(whole) * LOVELACE_PER_ADA + BigInt(padded || "0");
}

export function formatAda(lovelace: bigint): string {
  const negative = lovelace < 0n;
  const absolute = negative ? -lovelace : lovelace;
  const whole = absolute / LOVELACE_PER_ADA;
  const fraction = absolute % LOVELACE_PER_ADA;
  const wholeText = whole.toLocaleString("en-US");
  if (fraction === 0n) return `${negative ? "-" : ""}${wholeText}`;
  const fractionText = fraction
    .toString()
    .padStart(6, "0")
    .replace(/0+$/, "");
  return `${negative ? "-" : ""}${wholeText}.${fractionText}`;
}

export function formatAdaWithUnit(lovelace: bigint): string {
  return `${formatAda(lovelace)} ADA`;
}

// Pace takes 2 percent of the campaign budget, floored. The rest splits
// equally, and the indivisible remainder goes one lovelace at a time to
// the first beneficiaries, same as the off-chain planner, so the streams
// always add back up to the distributable amount exactly.
export const MIN_STREAM_LOVELACE = 1_500_000n;

export function campaignSplit(budgetLovelace: bigint, people: number) {
  const fee = (budgetLovelace * 2n) / 100n;
  const distributable = budgetLovelace - fee;
  const base = people > 0 ? distributable / BigInt(people) : 0n;
  const remainder =
    people > 0 ? distributable - base * BigInt(people) : distributable;
  const shares =
    people > 0
      ? Array.from({ length: people }, (_, i) =>
          i < Number(remainder) ? base + 1n : base,
        )
      : [];
  return { fee, distributable, perPerson: base, remainder, shares };
}

/**
 * Backdate transaction validity by 60 seconds. A lower bound of exactly
 * now can round up to a future slot and be rejected as outside the
 * validity interval before the transaction reaches a block.
 */
export const VALIDITY_BACKDATE_MS = 60_000;
export function validityStart(nowMs: number = Date.now()): number {
  return nowMs - VALIDITY_BACKDATE_MS;
}
