// Pace status command. Prints the ContractsLibrary vesting script address
// for preprod and a sample campaign plan, so anyone can check the math
// without a wallet or a provider key. It sends nothing on chain.

import { planCampaign, vestingScriptAddress } from "./pace.js";

const now = Date.now();
const day = 24 * 60 * 60 * 1000;

// Throwaway testnet addresses for the sample. They hold nothing.
const plan = planCampaign({
  lockerAddress:
    "addr_test1qqhdh4l3jpd8kr8am26wu9trcvh87kwl39fw3d8c52es3cf8mn44ufaw3za0fl5dvm23f6zru47gplg66mx35tj7cnasfude5d",
  beneficiaryAddresses: [
    "addr_test1qzdz9nfda34cnutfnarwf8r540gel4jaegcht7mszhkddqvrzsyfrs8aem8h5dnv4upp93kv0dpuu6zv78st6pum5w2qt48ntw",
    "addr_test1qzctgc5wr0m2mgux5edxgxw09u4ew97w4rvjypsy307dtfjmk0mwt4y00uy4u3nv03fysjkpcjshm5ax7xluv088dtaqpwj33z",
  ],
  totalBudget: 100_000_000n,
  startTime: now,
  endTime: now + 28 * day,
  recoveryTime: now + 35 * day,
});

console.log("Pace, vested reward campaigns on Cardano");
console.log(`Vesting script address (preprod): ${vestingScriptAddress(0)}`);
console.log("Sample campaign, 100 ADA budget, 2 beneficiaries, 28 days:");
console.log(`  Pace fee (2 percent): ${plan.fee} lovelace`);
console.log(`  Distributable: ${plan.distributable} lovelace`);
for (const stream of plan.streams)
  console.log(`  Stream for ${stream.address}: ${stream.amount} lovelace`);
console.log("Sample only. Nothing was sent on chain.");
