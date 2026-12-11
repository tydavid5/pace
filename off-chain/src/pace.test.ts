import { describe, expect, it } from "vitest";

import {
  campaignFee,
  campaignLockParts,
  claimableAt,
  credentialOf,
  planCampaign,
  claimStreamParts,
  recoverStreamParts,
  recoverableAt,
  validityStart,
  remainderAt,
  splitEqually,
  vestingScriptAddress,
} from "./pace.js";

// Throwaway testnet addresses, generated for these tests. They hold nothing.
const LOCKER =
  "addr_test1qqhdh4l3jpd8kr8am26wu9trcvh87kwl39fw3d8c52es3cf8mn44ufaw3za0fl5dvm23f6zru47gplg66mx35tj7cnasfude5d";
const ALICE =
  "addr_test1qzdz9nfda34cnutfnarwf8r540gel4jaegcht7mszhkddqvrzsyfrs8aem8h5dnv4upp93kv0dpuu6zv78st6pum5w2qt48ntw";
const BOB =
  "addr_test1qzctgc5wr0m2mgux5edxgxw09u4ew97w4rvjypsy307dtfjmk0mwt4y00uy4u3nv03fysjkpcjshm5ax7xluv088dtaqpwj33z";
const CAROL =
  "addr_test1qr0a5ws5mkzd8mncx240jp9q6cxswllavztl2c83z50nvvq6wkfnk0thrqvrkktngk6dn8n3trpjmwhrcpxh93x8x2fqr5jvkp";

const START = 1_800_000_000_000;
const END = START + 28 * 24 * 60 * 60 * 1000;
const RECOVERY = END + 7 * 24 * 60 * 60 * 1000;

function plan(overrides: Partial<Parameters<typeof planCampaign>[0]> = {}) {
  return planCampaign({
    lockerAddress: LOCKER,
    beneficiaryAddresses: [ALICE, BOB, CAROL],
    totalBudget: 100_000_000n,
    startTime: START,
    endTime: END,
    recoveryTime: RECOVERY,
    ...overrides,
  });
}

describe("campaign fee", () => {
  it("takes exactly 2 percent of a round budget", () => {
    expect(campaignFee(100_000_000n)).toBe(2_000_000n);
  });

  it("floors on odd budgets so the fee never overcharges", () => {
    expect(campaignFee(101n)).toBe(2n);
    expect(campaignFee(49n)).toBe(0n);
  });

  it("rejects a negative budget", () => {
    expect(() => campaignFee(-1n)).toThrow();
  });
});

describe("equal split", () => {
  it("shares always add back up to the exact amount", () => {
    for (const [amount, n] of [
      [98_000_000n, 3],
      [100n, 3],
      [7n, 7],
      [1n, 1],
      [999_999n, 13],
    ] as const) {
      const shares = splitEqually(amount, n);
      expect(shares).toHaveLength(n);
      expect(shares.reduce((a, b) => a + b, 0n)).toBe(amount);
    }
  });

  it("gives the remainder one unit at a time, in order", () => {
    expect(splitEqually(100n, 3)).toEqual([34n, 33n, 33n]);
  });

  it("rejects splitting across nobody", () => {
    expect(() => splitEqually(100n, 0)).toThrow();
  });
});

describe("campaign plan", () => {
  it("locks the distributable amount, fee kept out of the streams", () => {
    const p = plan();
    expect(p.fee).toBe(2_000_000n);
    expect(p.distributable).toBe(98_000_000n);
    expect(p.streams.reduce((sum, s) => sum + s.amount, 0n)).toBe(
      p.distributable,
    );
    expect(p.scriptAddress).toBe(vestingScriptAddress(0));
  });

  it("builds one datum per beneficiary with the locker as recoverer", () => {
    const p = plan();
    expect(p.streams).toHaveLength(3);
    for (const stream of p.streams) {
      expect(stream.datum.locker).toEqual(credentialOf(LOCKER));
      expect(stream.datum.beneficiary).toEqual(credentialOf(stream.address));
      expect(stream.datum.vesting).toEqual([
        { policyId: "", assetName: "", total: stream.amount },
      ]);
      expect(stream.datum.startTime).toBe(START);
      expect(stream.datum.endTime).toBe(END);
      expect(stream.datum.recoveryTime).toBe(RECOVERY);
    }
  });

  it("lock parts pay the vesting script, one output per stream", () => {
    const now = START;
    const parts = campaignLockParts(plan(), 0, now);
    const outputs = parts.filter((part) => part.kind === "output");
    expect(outputs).toHaveLength(3);
    for (const part of outputs) {
      if (part.kind === "output")
        expect(part.output.address).toBe(vestingScriptAddress(0));
    }
    expect(parts).toContainEqual({ kind: "validity", from: now - 60_000 });
  });

  it("rejects a schedule where recovery could pull unvested rewards", () => {
    expect(() => plan({ recoveryTime: END })).toThrow(/Recovery/);
    expect(() => plan({ recoveryTime: START })).toThrow(/Recovery/);
    expect(() => plan({ endTime: START })).toThrow(/end/);
  });

  it("rejects duplicate beneficiaries, who would get double streams", () => {
    expect(() => plan({ beneficiaryAddresses: [ALICE, ALICE] })).toThrow(
      /Duplicate/,
    );
  });

  it("rejects empty and dust campaigns", () => {
    expect(() => plan({ beneficiaryAddresses: [] })).toThrow();
    expect(() => plan({ totalBudget: 0n })).toThrow();
    expect(() => plan({ totalBudget: 2n })).toThrow(/too small/);
  });

  it("rejects addresses that are not Cardano addresses", () => {
    expect(() => plan({ beneficiaryAddresses: ["not-an-address"] })).toThrow();
    expect(() => credentialOf("")).toThrow();
  });
});

describe("claimable amount", () => {
  const stream = plan().streams[0];

  it("is zero before the start and at the start", () => {
    expect(claimableAt(stream, START - 1)).toBe(0n);
    expect(claimableAt(stream, START)).toBe(0n);
  });

  it("is half at the midpoint, floored", () => {
    const mid = START + (END - START) / 2;
    expect(claimableAt(stream, mid)).toBe(stream.amount / 2n);
  });

  it("is the full amount at and after the end", () => {
    expect(claimableAt(stream, END)).toBe(stream.amount);
    expect(claimableAt(stream, END + 10_000_000)).toBe(stream.amount);
  });

  it("never goes backwards as time passes", () => {
    let previous = 0n;
    for (let i = 0; i <= 20; i++) {
      const now = START + ((END - START) * i) / 20;
      const claimable = claimableAt(stream, now);
      expect(claimable).toBeGreaterThanOrEqual(previous);
      previous = claimable;
    }
  });

  it("subtracts earlier partial claims and never goes negative", () => {
    const mid = START + (END - START) / 2;
    const half = claimableAt(stream, mid);
    expect(claimableAt(stream, mid, half)).toBe(0n);
    expect(claimableAt(stream, END, half)).toBe(stream.amount - half);
    expect(claimableAt(stream, mid, stream.amount)).toBe(0n);
    expect(() => claimableAt(stream, mid, -1n)).toThrow();
  });

  it("remainder after a partial claim is what stays locked", () => {
    const mid = START + (END - START) / 2;
    const remainder = remainderAt(stream.datum, mid);
    expect(remainder).toEqual([
      {
        policyId: "",
        assetName: "",
        total: stream.amount - claimableAt(stream, mid),
      },
    ]);
    expect(remainderAt(stream.datum, END)).toEqual([]);
  });
});

describe("recovery", () => {
  const stream = plan().streams[0];

  it("is only possible after the recovery time", () => {
    expect(recoverableAt(stream.datum, END)).toBe(false);
    expect(recoverableAt(stream.datum, RECOVERY)).toBe(true);
    expect(recoverableAt(stream.datum, RECOVERY + 1)).toBe(true);
  });
});

describe("audit loopholes", () => {
  it("rejects ADA streams under the 1.5 ADA min UTxO floor", () => {
    expect(() =>
      plan({ totalBudget: 4_000_000n, beneficiaryAddresses: [ALICE, BOB, CAROL] }),
    ).toThrow(/1.5 ADA/);
  });

  it("rejects a script beneficiary, who could never claim", () => {
    expect(() =>
      plan({ beneficiaryAddresses: [vestingScriptAddress(0)] }),
    ).toThrow(/key address/);
  });

  it("rejects fractional millisecond times", () => {
    expect(() => plan({ startTime: START + 0.5 })).toThrow(/POSIX/);
  });

  it("rejects a malformed policy id and asset name", () => {
    expect(() => plan({ policyId: "xyz" })).toThrow(/Policy id/);
    expect(() =>
      plan({ policyId: "a".repeat(56), assetName: "abc" }),
    ).toThrow(/Asset name/);
  });

  it("claim parts refuse when everything vested was already claimed", () => {
    const stream = plan().streams[0];
    const mid = START + (END - START) / 2;
    const half = claimableAt(stream, mid);
    const fakeUtxo = {
      input: { txHash: "00".repeat(32), outputIndex: 0 },
      output: { address: vestingScriptAddress(0), amount: [] },
    } as never;
    expect(() => claimStreamParts(fakeUtxo, stream.datum, mid, half)).toThrow(
      /Nothing has vested/,
    );
  });
});

describe("validity timing", () => {
  const stream = plan().streams[0];
  const fakeUtxo = {
    input: { txHash: "00".repeat(32), outputIndex: 0 },
    output: { address: vestingScriptAddress(0), amount: [] },
  } as never;

  it("backdates validity by 60 seconds so it cannot round into a future slot", () => {
    expect(validityStart(1_800_000_000_000)).toBe(1_799_999_940_000);
  });

  it("claim parts carry the backdated validity start", () => {
    const now = START + (END - START) / 2;
    expect(claimStreamParts(fakeUtxo, stream.datum, now)).toContainEqual({
      kind: "validity",
      from: now - 60_000,
    });
  });

  it("recover parts carry the backdated validity start", () => {
    const now = RECOVERY + 60_000;
    expect(recoverStreamParts(fakeUtxo, stream.datum, now)).toContainEqual({
      kind: "validity",
      from: RECOVERY,
    });
  });

  it("refuses recovery in the first minute after the recovery time", () => {
    expect(() =>
      recoverStreamParts(fakeUtxo, stream.datum, RECOVERY + 59_999),
    ).toThrow(/Wait a minute/);
  });
});
