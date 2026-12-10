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

Copy `.env.example` to `.env` and fill in a Blockfrost preprod key when
chain reads are wired. No key is needed for the current screens, and no
real key belongs in this repo.

## What is wired

Wallet connection through CIP-30 is real: listing wallets, connecting,
reading the address and network, warning on mainnet, disconnecting, and
restoring on refresh only when the wallet is still enabled.

The campaign form checks are real, including the 2 percent fee split.
The dashboard numbers are demo data, clearly labelled, and the time
slider only changes the preview.

Transaction building is not wired yet. Locking and claiming say so
plainly instead of pretending to succeed. The next step is connecting
the ContractsLibrary vesting builders through Mesh and the wallet
signer.

Vesting maths lives in `src/vesting.ts` for now. It matches the
off-chain rule: nothing before the start, everything at or after the
end, and a floored straight line in between. When the frontend starts
importing the off-chain package, delete the local copy so there is one
source of truth.
