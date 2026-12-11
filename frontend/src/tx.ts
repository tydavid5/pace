// Real campaign lock transaction, built with Mesh and the ContractsLibrary
// linear vesting builder. One vesting stream per beneficiary, locked at the
// library script address on preprod. The wallet signs and submits.
//
// Provider is Koios preprod public tier, no API key required. An optional
// VITE_KOIOS_API_KEY raises rate limits, and an optional
// VITE_BLOCKFROST_PREPROD_KEY switches to Blockfrost if set. Mesh reads
// protocol parameters and UTxOs through the provider. It never invents a
// transaction hash.

import {
  cancelParts,
  claimParts,
  lockParts,
  vestingScriptAddress,
  type VestingDatum,
} from "@contracts-library/meshjs";
import {
  BlockfrostProvider,
  BrowserWallet,
  KoiosProvider,
  deserializeAddress,
  TxBuilder,
  validity,
} from "@meshsdk/core";

import {
  campaignSplit,
  MIN_STREAM_LOVELACE,
  VALIDITY_BACKDATE_MS,
  validityStart,
  vestedQuantity,
} from "./vesting";

export interface LockCampaignInput {
  walletName: string;
  lockerAddress: string;
  beneficiaryAddresses: string[];
  totalBudgetLovelace: bigint;
  startTime: number;
  endTime: number;
  recoveryTime: number;
}

function credentialOf(address: string) {
  const parsed = deserializeAddress(address);
  if (parsed.pubKeyHash) return { kind: "key" as const, hash: parsed.pubKeyHash };
  if (parsed.scriptHash)
    return { kind: "script" as const, hash: parsed.scriptHash };
  throw new Error(`Address has no payment credential: ${address}`);
}

export async function lockCampaign(
  input: LockCampaignInput,
): Promise<{ txHash: string; fee: bigint; distributable: bigint }> {
  if (
    !(
      input.startTime < input.endTime &&
      input.endTime < input.recoveryTime
    )
  )
    throw new Error("Dates must run start, then end, then recovery.");
  if (input.endTime <= Date.now())
    throw new Error("The end date is in the past, rewards would already be fully unlocked.");
  const seen = new Set<string>();
  for (const address of input.beneficiaryAddresses) {
    const credential = credentialOf(address);
    if (credential.kind !== "key")
      throw new Error(
        `Beneficiary must be a key address, Pace cannot authorize a script credential: ${address}`,
      );
    const key = credential.hash.toLowerCase();
    if (seen.has(key))
      throw new Error(`Duplicate beneficiary payment credential: ${address}`);
    seen.add(key);
  }
  const split = campaignSplit(
    input.totalBudgetLovelace,
    input.beneficiaryAddresses.length,
  );
  if (split.shares.some((share) => share < MIN_STREAM_LOVELACE))
    throw new Error(
      "Campaign budget is too small: every stream must be at least 1.5 ADA, the min UTxO floor.",
    );

  const provider = makeProvider();
  const wallet = await BrowserWallet.enable(input.walletName);
  const networkId = await wallet.getNetworkId();
  if (networkId !== 0)
    throw new Error("Wallet is not on a test network. Switch it to preprod.");

  const locker = credentialOf(input.lockerAddress);
  if (locker.kind !== "key")
    throw new Error("Locker must be a key address, Pace cannot authorize a script credential.");
  const parts = input.beneficiaryAddresses.flatMap((address, i) => {
    const datum: VestingDatum = {
      beneficiary: credentialOf(address),
      locker,
      vesting: [{ policyId: "", assetName: "", total: split.shares[i] }],
      startTime: input.startTime,
      endTime: input.endTime,
      recoveryTime: input.recoveryTime,
    };
    return lockParts({ datum, networkId: 0 });
  });

  const builder = new TxBuilder({ network: "preprod", provider });
  const built = await builder.build(
    [...parts, validity({ from: validityStart() })],
    { payer: wallet },
  );
  const signed = await wallet.signTx(built.tx);
  const txHash = await wallet.submitTx(signed);
  return { txHash, fee: split.fee, distributable: split.distributable };
}

export interface StreamInput {
  walletName: string;
  /** Connected wallet address, must match beneficiary for claim, locker for recovery. */
  walletAddress: string;
  /** Transaction hash of the lock, or of the last partial claim. */
  vestingTxHash: string;
  vestingOutputIndex: number;
  beneficiaryAddress: string;
  lockerAddress: string;
  /** Original stream total in lovelace. */
  totalLovelace: bigint;
  /** Lovelace already claimed in earlier partial claims. */
  alreadyClaimedLovelace: bigint;
  startTime: number;
  endTime: number;
  recoveryTime: number;
}

function makeProvider(): KoiosProvider | BlockfrostProvider {
  const blockfrostKey = (
    import.meta.env.VITE_BLOCKFROST_PREPROD_KEY ?? ""
  ).trim();
  if (blockfrostKey) return new BlockfrostProvider(blockfrostKey);
  const koiosKey = (import.meta.env.VITE_KOIOS_API_KEY ?? "").trim();
  // Public tier needs no key. Network form only, the base URL form
  // sends an empty auth token and Koios rejects it with 403.
  return koiosKey
    ? new KoiosProvider("preprod", koiosKey)
    : new KoiosProvider("preprod");
}

function keyCredential(address: string, role: string) {
  if (!address.startsWith("addr_test1"))
    throw new Error(`${role} address is not a preprod address: ${address}`);
  const credential = credentialOf(address);
  if (credential.kind !== "key")
    throw new Error(
      `${role} must be a key address, Pace cannot authorize a script credential: ${address}`,
    );
  return credential;
}

async function prepareStream(input: StreamInput, role: "beneficiary" | "locker") {
  const provider = makeProvider();
  if (!/^[0-9a-fA-F]{64}$/.test(input.vestingTxHash.trim()))
    throw new Error("Vesting transaction hash must be 64 hex characters. Nothing was sent.");
  if (!Number.isInteger(input.vestingOutputIndex) || input.vestingOutputIndex < 0)
    throw new Error("Vesting output index must be a whole number, zero or more. Nothing was sent.");
  if (
    !(
      Number.isSafeInteger(input.startTime) &&
      Number.isSafeInteger(input.endTime) &&
      Number.isSafeInteger(input.recoveryTime) &&
      input.startTime < input.endTime &&
      input.endTime < input.recoveryTime
    )
  )
    throw new Error("Dates must run start, then end, then recovery. Nothing was sent.");
  if (input.totalLovelace < MIN_STREAM_LOVELACE)
    throw new Error("Stream total must be at least 1.5 ADA, the min UTxO floor. Nothing was sent.");
  if (input.alreadyClaimedLovelace < 0n || input.alreadyClaimedLovelace >= input.totalLovelace)
    throw new Error("Already claimed must be less than the stream total. Nothing was sent.");

  const beneficiary = keyCredential(input.beneficiaryAddress, "Beneficiary");
  const locker = keyCredential(input.lockerAddress, "Locker");
  const walletCredential = keyCredential(input.walletAddress, "Wallet");
  const expected = role === "beneficiary" ? beneficiary : locker;
  if (walletCredential.hash.toLowerCase() !== expected.hash.toLowerCase())
    throw new Error(
      role === "beneficiary"
        ? "Connected wallet is not the beneficiary of this stream, so it cannot claim. Nothing was sent."
        : "Connected wallet is not the locker of this stream, so it cannot recover. Nothing was sent.",
    );

  const wallet = await BrowserWallet.enable(input.walletName);
  const networkId = await wallet.getNetworkId();
  if (networkId !== 0)
    throw new Error("Wallet is not on a test network. Switch it to preprod. Nothing was sent.");

  const utxos = await provider.fetchUTxOs(
    input.vestingTxHash.trim().toLowerCase(),
    input.vestingOutputIndex,
  );
  const vestingUtxo = utxos.find(
    (utxo) => utxo.input.outputIndex === input.vestingOutputIndex,
  );
  if (!vestingUtxo)
    throw new Error(
      "That vesting output was not found on preprod. Check the transaction hash and output index. Nothing was sent.",
    );
  if (vestingUtxo.output.address !== vestingScriptAddress(0))
    throw new Error(
      "That output is not at the ContractsLibrary vesting script address, so Pace will not spend it. Nothing was sent.",
    );
  const locked = vestingUtxo.output.amount.find(
    (asset) => asset.unit === "lovelace",
  );
  const expectedRemaining = input.totalLovelace - input.alreadyClaimedLovelace;
  if (!locked || BigInt(locked.quantity) !== expectedRemaining)
    throw new Error(
      "The amount still locked in that output does not match stream total minus already claimed. " +
        "Check the total and already claimed amounts. Nothing was sent.",
    );

  const datum: VestingDatum = {
    beneficiary,
    locker,
    vesting: [{ policyId: "", assetName: "", total: input.totalLovelace }],
    startTime: input.startTime,
    endTime: input.endTime,
    recoveryTime: input.recoveryTime,
  };
  return { provider, wallet, vestingUtxo, datum };
}

export async function claimStream(
  input: StreamInput,
): Promise<{ txHash: string; claimableLovelace: bigint }> {
  const validFrom = validityStart();
  const vested = vestedQuantity(
    input.totalLovelace,
    input.startTime,
    input.endTime,
    validFrom,
  );
  const claimable =
    vested > input.alreadyClaimedLovelace
      ? vested - input.alreadyClaimedLovelace
      : 0n;
  if (claimable === 0n)
    throw new Error("Nothing has vested beyond what was already claimed, so there is nothing to claim. Nothing was sent.");
  const { provider, wallet, vestingUtxo, datum } = await prepareStream(
    input,
    "beneficiary",
  );
  const builder = new TxBuilder({ network: "preprod", provider });
  const built = await builder.build(
    claimParts({ vestingUtxo, datum, validFrom }),
    { payer: wallet },
  );
  const signed = await wallet.signTx(built.tx);
  const txHash = await wallet.submitTx(signed);
  return { txHash, claimableLovelace: claimable };
}

export async function recoverStream(
  input: StreamInput,
): Promise<{ txHash: string; remainingLovelace: bigint }> {
  const now = Date.now();
  if (now < input.recoveryTime)
    throw new Error("Recovery date has not passed yet, so the locker cannot recover. Nothing was sent.");
  if (now < input.recoveryTime + VALIDITY_BACKDATE_MS)
    throw new Error("Recovery date has only just passed. Wait a minute so the transaction validity window is safely after it, then try again. Nothing was sent.");
  const { provider, wallet, vestingUtxo, datum } = await prepareStream(
    input,
    "locker",
  );
  const builder = new TxBuilder({ network: "preprod", provider });
  const built = await builder.build(
    cancelParts({ vestingUtxo, datum, validFrom: validityStart(now) }),
    { payer: wallet },
  );
  const signed = await wallet.signTx(built.tx);
  const txHash = await wallet.submitTx(signed);
  return {
    txHash,
    remainingLovelace: input.totalLovelace - input.alreadyClaimedLovelace,
  };
}
