// Pace: vested reward campaigns on Cardano.
//
// A protocol locks campaign rewards once. Each beneficiary gets one linear
// vesting stream from ContractsLibrary. Rewards unlock over time, the
// beneficiary claims what has vested at any point, and the locker can
// recover whatever is left after the recovery time.
//
// Pace writes no validator of its own. The vesting validator, its datum
// format, and the lock, claim, and cancel transaction parts all come from
// @contracts-library/meshjs. This file is the campaign layer on top: fee
// math, equal splits, schedule checks, and claimable amounts.

import {
  cancelParts,
  claimParts,
  lockParts,
  requiredRemainder,
  vestedQuantity,
  vestingScriptAddress,
  type Credential,
  type VestedAsset,
  type VestingDatum,
} from "@contracts-library/meshjs";
import {
  deserializeAddress,
  validity,
  type PartEntry,
  type UTxO,
} from "@meshsdk/core";

export type { Credential, VestedAsset, VestingDatum };
export { vestingScriptAddress };

/** Pace charges 2 percent of campaign rewards. */
export const FEE_BPS = 200n;
/**
 * Smallest ADA stream Pace will plan. The vesting lock output is floored
 * to 1.5 ADA for min UTxO, and any ADA above the scheduled total is not
 * schedule protected, the beneficiary could sweep it on a first claim.
 * Requiring the share itself to reach the floor keeps every lovelace in
 * the stream on schedule.
 */
export const MIN_STREAM_LOVELACE = 1_500_000n;
const BPS_DENOMINATOR = 10_000n;
/**
 * Backdate transaction validity by 60 seconds. A lower bound of exactly
 * now can round up to a future slot and be rejected as outside the
 * validity interval before the transaction reaches a block.
 */
export const VALIDITY_BACKDATE_MS = 60_000;
export function validityStart(now: number = Date.now()): number {
  return now - VALIDITY_BACKDATE_MS;
}

export interface CampaignInput {
  /** Address that locks the rewards and can recover leftovers. */
  lockerAddress: string;
  /** Beneficiary addresses, one vesting stream each. No duplicates. */
  beneficiaryAddresses: string[];
  /**
   * Total campaign budget in the reward asset's smallest unit, fee included.
   * For ADA campaigns this is lovelace.
   */
  totalBudget: bigint;
  /** Reward asset. Empty policy id and asset name means ADA. */
  policyId?: string;
  assetName?: string;
  /** POSIX milliseconds. Vesting starts here. Nothing is claimable before. */
  startTime: number;
  /** POSIX milliseconds. Fully vested here. Must be after startTime. */
  endTime: number;
  /**
   * POSIX milliseconds. After this the locker can recover unclaimed rewards.
   * Must be after endTime, so a locker can never pull unvested rewards back.
   */
  recoveryTime: number;
  /** 0 for test networks such as preprod, 1 for mainnet. */
  networkId?: number;
}

export interface BeneficiaryStream {
  address: string;
  /** This beneficiary's share of the distributable amount. */
  amount: bigint;
  datum: VestingDatum;
}

export interface CampaignPlan {
  /** 2 percent of the budget, floored. Paid to Pace by the protocol. */
  fee: bigint;
  /** Budget minus fee. Split across beneficiaries, remainder included. */
  distributable: bigint;
  streams: BeneficiaryStream[];
  /** Address every stream locks at, for the campaign network. */
  scriptAddress: string;
}

/** The Pace fee on a campaign budget: 2 percent, floored, never negative. */
export function campaignFee(totalBudget: bigint): bigint {
  if (totalBudget < 0n) throw new Error("Campaign budget cannot be negative");
  return (totalBudget * FEE_BPS) / BPS_DENOMINATOR;
}

/**
 * Split an amount equally across n beneficiaries. The indivisible remainder
 * goes one unit at a time to the first beneficiaries, in list order, so the
 * shares always add back up to the exact amount. Nothing is lost to
 * rounding and nothing is created.
 */
export function splitEqually(amount: bigint, n: number): bigint[] {
  if (amount < 0n) throw new Error("Amount to split cannot be negative");
  if (!Number.isInteger(n) || n < 1)
    throw new Error("Need at least one beneficiary to split across");
  const base = amount / BigInt(n);
  const remainder = amount % BigInt(n);
  return Array.from({ length: n }, (_, i) =>
    i < Number(remainder) ? base + 1n : base,
  );
}

/** Payment credential of a bech32 address, key or script. */
export function credentialOf(address: string): Credential {
  let parsed: ReturnType<typeof deserializeAddress>;
  try {
    parsed = deserializeAddress(address);
  } catch {
    throw new Error(`Not a valid Cardano address: ${address}`);
  }
  if (parsed.pubKeyHash) return { kind: "key", hash: parsed.pubKeyHash };
  if (parsed.scriptHash) return { kind: "script", hash: parsed.scriptHash };
  throw new Error(`Address has no payment credential: ${address}`);
}

/**
 * Payment credential for a campaign party. Pace wires no script
 * authorizer, so a script credential could never claim or recover.
 * Reject it at planning time instead of locking funds nobody can move.
 * Also rejects an address from the wrong network.
 */
function keyCredentialOf(
  address: string,
  networkId: number,
  role: string,
): Credential {
  const expectedPrefix = networkId === 0 ? "addr_test1" : "addr1";
  if (!address.startsWith(expectedPrefix))
    throw new Error(
      `${role} address is on the wrong network: ${address}`,
    );
  const credential = credentialOf(address);
  if (credential.kind !== "key")
    throw new Error(
      `${role} must be a key address, Pace cannot authorize a script credential: ${address}`,
    );
  return credential;
}

function assertSchedule(input: CampaignInput): void {
  for (const [name, value] of [
    ["startTime", input.startTime],
    ["endTime", input.endTime],
    ["recoveryTime", input.recoveryTime],
  ] as const) {
    if (!Number.isSafeInteger(value) || value < 0)
      throw new Error(`${name} must be a valid POSIX time in milliseconds`);
  }
  if (input.startTime >= input.endTime)
    throw new Error("Campaign end must be after its start");
  if (input.endTime >= input.recoveryTime)
    throw new Error(
      "Recovery time must be after the campaign end, so unvested rewards can never be pulled back",
    );
}

/**
 * Plan a campaign: fee, split, and one vesting datum per beneficiary.
 * Pure. No wallet, no network. Throws on any input that would lock rewards
 * in a stream nobody could claim from.
 */
export function planCampaign(input: CampaignInput): CampaignPlan {
  assertSchedule(input);
  if (input.totalBudget <= 0n)
    throw new Error("Campaign budget must be more than zero");
  if (input.beneficiaryAddresses.length === 0)
    throw new Error("A campaign needs at least one beneficiary");
  const networkId = input.networkId ?? 0;
  if (networkId !== 0 && networkId !== 1)
    throw new Error("Network id must be 0 for test networks or 1 for mainnet");
  const locker = keyCredentialOf(input.lockerAddress, networkId, "Locker");
  const beneficiaryCredentials = input.beneficiaryAddresses.map((address) =>
    keyCredentialOf(address, networkId, "Beneficiary"),
  );
  const seen = new Set<string>();
  for (const [i, credential] of beneficiaryCredentials.entries()) {
    const key = `${credential.kind}:${credential.hash.toLowerCase()}`;
    if (seen.has(key))
      throw new Error(
        `Duplicate beneficiary: ${input.beneficiaryAddresses[i]} shares a payment credential with an earlier beneficiary`,
      );
    seen.add(key);
  }

  const fee = campaignFee(input.totalBudget);
  const distributable = input.totalBudget - fee;
  const shares = splitEqually(distributable, input.beneficiaryAddresses.length);
  const policyId = (input.policyId ?? "").toLowerCase();
  const assetName = (input.assetName ?? "").toLowerCase();
  if (policyId === "" && assetName !== "")
    throw new Error("An asset name without a policy id is not a real asset");
  if (policyId !== "" && !/^[0-9a-f]{56}$/.test(policyId))
    throw new Error("Policy id must be 56 hex characters");
  if (!/^([0-9a-f]{2}){0,32}$/.test(assetName))
    throw new Error("Asset name must be even length hex, at most 64 characters");
  if (shares.some((share) => share <= 0n))
    throw new Error(
      "Campaign budget is too small: every beneficiary must receive at least one unit after the fee",
    );
  if (policyId === "" && shares.some((share) => share < MIN_STREAM_LOVELACE))
    throw new Error(
      "Campaign budget is too small: every ADA stream must be at least 1.5 ADA, the min UTxO floor, or the extra ADA would not be schedule protected",
    );

  const streams = input.beneficiaryAddresses.map((address, i) => ({
    address,
    amount: shares[i],
    datum: {
      beneficiary: beneficiaryCredentials[i],
      locker,
      vesting: [{ policyId, assetName, total: shares[i] }],
      startTime: input.startTime,
      endTime: input.endTime,
      recoveryTime: input.recoveryTime,
    } satisfies VestingDatum,
  }));

  return {
    fee,
    distributable,
    streams,
    scriptAddress: vestingScriptAddress(networkId),
  };
}

/**
 * Transaction parts that lock every stream in a planned campaign.
 * Build them with a Mesh TxBuilder and the protocol wallet as payer.
 * The fee is not taken here: the protocol pays it as its own output, so the
 * vesting streams always hold exactly the distributable amount.
 */
export function campaignLockParts(
  plan: CampaignPlan,
  networkId = 0,
  now: number = Date.now(),
): PartEntry[] {
  return [
    ...plan.streams.flatMap((stream) =>
      lockParts({ datum: stream.datum, networkId }),
    ),
    validity({ from: validityStart(now) }),
  ];
}

/**
 * How much of a stream is claimable at `now`, given what the beneficiary has
 * already claimed from earlier partial claims. Floored, never negative, and
 * never more than the stream total.
 */
export function claimableAt(
  stream: Pick<BeneficiaryStream, "amount" | "datum">,
  now: number,
  alreadyClaimed = 0n,
): bigint {
  if (alreadyClaimed < 0n)
    throw new Error("Already claimed cannot be negative");
  const vested = vestedQuantity(
    stream.amount,
    stream.datum.startTime,
    stream.datum.endTime,
    now,
  );
  return vested > alreadyClaimed ? vested - alreadyClaimed : 0n;
}

/**
 * What must stay locked after a claim at `now`. Empty when fully vested,
 * which means the claim needs no continuing output.
 */
export function remainderAt(datum: VestingDatum, now: number): VestedAsset[] {
  return requiredRemainder(datum, now);
}

/** True when the locker may recover a stream's remainder at `now`. */
export function recoverableAt(datum: VestingDatum, now: number): boolean {
  return now >= datum.recoveryTime;
}

/** Transaction parts for a beneficiary claim. Signer must be the beneficiary. */
export function claimStreamParts(
  vestingUtxo: UTxO,
  datum: VestingDatum,
  now: number,
  alreadyClaimed = 0n,
): PartEntry[] {
  if (datum.vesting.length !== 1)
    throw new Error("Pace streams hold exactly one asset");
  const validFrom = validityStart(now);
  if (
    claimableAt(
      { amount: datum.vesting[0].total, datum },
      validFrom,
      alreadyClaimed,
    ) === 0n
  )
    throw new Error("Nothing has vested yet, so there is nothing to claim");
  return claimParts({ vestingUtxo, datum, validFrom });
}

/** Transaction parts for locker recovery. Signer must be the locker. */
export function recoverStreamParts(
  vestingUtxo: UTxO,
  datum: VestingDatum,
  now: number,
): PartEntry[] {
  const validFrom = validityStart(now);
  if (!recoverableAt(datum, validFrom))
    throw new Error(
      "Recovery time has not passed yet, or has only just passed. Wait a minute so the validity window is safely after it.",
    );
  return cancelParts({ vestingUtxo, datum, validFrom });
}
