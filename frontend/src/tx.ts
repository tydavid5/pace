// Real campaign lock transaction, built with Mesh and the ContractsLibrary
// linear vesting builder. One vesting stream per beneficiary, locked at the
// library script address on preprod. The wallet signs and submits.
//
// This needs a Blockfrost preprod key in VITE_BLOCKFROST_PREPROD_KEY so Mesh
// can read protocol parameters and the wallet UTxOs. Without a key it throws
// a plain error and nothing is sent. It never invents a transaction hash.

import { lockParts, type VestingDatum } from "@contracts-library/meshjs";
import {
  BlockfrostProvider,
  BrowserWallet,
  deserializeAddress,
  TxBuilder,
} from "@meshsdk/core";

import { campaignSplit, MIN_STREAM_LOVELACE } from "./vesting";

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
  const key = (import.meta.env.VITE_BLOCKFROST_PREPROD_KEY ?? "").trim();
  if (!key) {
    throw new Error(
      "No Blockfrost preprod key is set, so the transaction cannot be built. " +
        "Add VITE_BLOCKFROST_PREPROD_KEY to frontend/.env and restart. Nothing was sent.",
    );
  }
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

  const provider = new BlockfrostProvider(key);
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
  const built = await builder.build(parts, { payer: wallet });
  const signed = await wallet.signTx(built.tx);
  const txHash = await wallet.submitTx(signed);
  return { txHash, fee: split.fee, distributable: split.distributable };
}
