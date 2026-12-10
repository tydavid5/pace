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

// Pace takes 2 percent of the campaign budget. The rest is split evenly,
// and any leftover lovelace from the split stays undistributed rather
// than being rounded up for one person.
export function campaignSplit(budgetLovelace: bigint, people: number) {
  const fee = (budgetLovelace * 2n) / 100n;
  const distributable = budgetLovelace - fee;
  const perPerson = people > 0 ? distributable / BigInt(people) : 0n;
  const remainder = people > 0 ? distributable - perPerson * BigInt(people) : distributable;
  return { fee, distributable, perPerson, remainder };
}
