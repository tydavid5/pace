# Pace

Rewards at the right pace.

Protocols pay rewards in one lump, users sell at once, and the price
crashes. Pace fixes that. A protocol locks campaign rewards once, each
person gets a vesting stream, and rewards unlock steadily over time.
People claim what has unlocked whenever they like. Anything left
unclaimed after the recovery date can go back to the protocol.

Built for the Cardano DevX Hackathon, Dec 10 to 13, 2026. Team: Taiwo
John (5).

## How it works

1. A protocol sets a budget, beneficiary addresses, and three dates:
   start, end, and recovery.
2. Pace charges a 2 percent fee. The rest splits equally across
   beneficiaries. On preprod the fee is shown in the split and stays
   in the protocol wallet, mainnet campaigns are invoiced.
3. One transaction locks one linear vesting stream per person, using the
   ContractsLibrary vesting validator. Pace writes no validator of its
   own.
4. Rewards unlock in a straight line from start to end. Claims pay what
   has unlocked and leave the rest locked.
5. After the recovery date, the protocol can recover what is left.

## Run it

You need Node 22 or newer, Aiken 1.1.24, and just.

```bash
just build      # on-chain tests compile, off-chain library builds
just test       # Aiken checks, off-chain unit tests, devnet smoke test
just frontend   # web app on http://127.0.0.1:5173, against preprod
```

The frontend reads a Blockfrost preprod key from `frontend/.env`. Copy
`frontend/.env.example` to `frontend/.env` and add your own key. Without
a key the app still loads and the demo dashboard works, but locking a
campaign will tell you plainly that it cannot build the transaction.

## On chain

Network: Cardano preprod.

Vesting script address, from ContractsLibrary linear vesting 0.2.0:

```
addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq
```

Validator hash:
`22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1`

There is no Pace policy id, because Pace mints nothing. Campaigns lock
ADA at the vesting script address above. No campaign has been locked on
preprod yet, that needs a Blockfrost preprod key and faucet test ADA.
The transaction hash will be added here once one is locked. The web
dashboard is labelled demo data, claim transactions are not wired in
the frontend yet, the off-chain library builds claim and recovery
parts. Every ADA stream is at least 1.5 ADA, the min UTxO floor, so no
unprotected ADA sits in a stream.

## How Pace makes money

Two percent of campaign rewards, paid by the protocol. A 10,000 ADA
campaign pays Pace 200 ADA and shares 9,800 ADA across beneficiaries.
Protocols pay it because vested rewards do not get dumped on day one.

## Layout

- `frontend/` the web app, Vite and React, wallet connect through CIP-30
- `off-chain/` campaign planning, fee and split math, transaction parts
- `on-chain/` Aiken tests against the ContractsLibrary schedule math
- `devnet/` Yaci DevKit integration smoke test
- `spec/` what Pace does and the rules it keeps, in plain words

Licence: Apache-2.0, see LICENSE.

Scaffolded with cardano-init. ContractsLibrary is a preview release and
not audited, so Pace pins version 0.2.0 in both the Aiken and npm
dependencies.
