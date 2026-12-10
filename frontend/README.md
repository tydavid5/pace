# Pace frontend

Vite, React and TypeScript. Cardano preprod only.

## Run it

From this folder:

```bash
npm install
npm run dev
```

The dev server runs on port 5173. From the repo root, the parent
Justfile target will start the same thing.

## Build it

```bash
npm run build
```

## Settings

Chain reads go through Koios preprod public tier, no API key needed.
Copy `.env.example` to `.env` only to add an optional Koios key for
higher rate limits, or a Blockfrost preprod key to use Blockfrost
instead. Any key set there is browser visible, use restricted preprod
keys only, and no real key belongs in this repo.

## What is wired

Wallet connection through CIP-30 is real: listing wallets, connecting,
reading the address and network, warning on mainnet, disconnecting, and
restoring on refresh only when the wallet is still enabled.

The campaign form checks are real, including the 2 percent fee split.
The dashboard numbers are demo data, clearly labelled, and the time
slider only changes the preview.

Transaction building is wired through Mesh and the ContractsLibrary
vesting builders in `src/tx.ts`: lock a campaign, claim a stream as
beneficiary with already claimed accounted for, and recover a stream
as locker after the recovery date. Claim and recover first check the
vesting output is at the script address and still holds total minus
already claimed. None of this is proven on preprod yet, that needs a
faucet test ADA.

Vesting maths lives in `src/vesting.ts` for now. It matches the
off-chain rule: nothing before the start, everything at or after the
end, and a floored straight line in between. When the frontend starts
importing the off-chain package, delete the local copy so there is one
source of truth.
