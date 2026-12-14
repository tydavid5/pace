# Pace

Rewards at the right pace.

Protocols pay rewards in one lump, then users sell all at once, and the price
crashes. Pace is solving that problem. A protocol locks campaign rewards once, each
person gets a vesting stream, and rewards unlock steadily over time.
People claim what has unlocked whenever they like. Anything left
unclaimed after the recovery date can go back to the protocol.

Built for the Cardano DevX Hackathon, Dec 10 to 13, 2026. Team: Taiwo
John.

Live web app, against Cardano preprod:
https://pace-brown-two.vercel.app

Pitch video: https://youtu.be/Amu_1aCA2EM

## How it works

1. The protocol sets a budget, beneficiary addresses, and three dates:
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
just test       # Aiken 15 checks, off-chain 29 tests, devnet integration
just frontend   # web app on http://127.0.0.1:5173, against preprod
```

The frontend reads chain data through Koios preprod public tier, which
needs no API key. Copy `frontend/.env.example` to `frontend/.env` only
if you want to add an optional Koios key for higher rate limits, or a
Blockfrost preprod key to use Blockfrost instead.

## On chain

Network: Cardano preprod.

Vesting script address, from ContractsLibrary linear vesting 0.2.0:

```
addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq
```

Validator hash:
`22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1`

There is no Pace policy id, because Pace mints nothing. Campaigns lock
ADA at the vesting script address above.

Proven on preprod, Dec 10, 2026. A 100 test ADA campaign, 2 test ADA
fee shown not collected, 98 test ADA locked in one stream. Start
21:07 UTC, end 21:17 UTC, recovery Dec 11, 21:17 UTC.

Lock transaction, block 5514013:
[8ef9ba32d5ca17874d43dc2c5d352771a3bf0f4538474f1f2eaf6653ea80a838](https://preprod.cardanoscan.io/transaction/8ef9ba32d5ca17874d43dc2c5d352771a3bf0f4538474f1f2eaf6653ea80a838)

Claim transaction after full vesting, block 5514063, 98 test ADA
claimed minus the 0.264498 test ADA network fee:
[7f82b7d416d76d116029827a9ec0bcb00542655e4a4cb7cf29e8b44543dad898](https://preprod.cardanoscan.io/transaction/7f82b7d416d76d116029827a9ec0bcb00542655e4a4cb7cf29e8b44543dad898)

The web app is dark Cardano blue with framed panels, a vesting
schedule chart, ledger style amounts, haptic feedback on clicks,
errors, and success, and a responsive layout tested from 1280px
down to 320px. It has four parts. A dashboard labelled demo data, with a
slider to preview unlocking. A create campaign form that locks real
streams on preprod. A claim or recover panel for real streams: enter
the vesting transaction hash and output index, both addresses, the
original total, already claimed, and the dates as locked. It checks
the output sits at the vesting script and still holds total minus
already claimed, then builds the claim or recovery transaction for
your wallet to sign. Lock, claim, and recovery are all proven on preprod.
A campaign insights panel: save streams from a locked campaign in your
browser and Pace totals what has vested, what is claimable today, and
which recovery dates are close, with claimable and recovery alerts, CSV,
report, calendar and backup exports, one click prefill into the claim
panel, and a getting started checklist. Insight figures come from what
you saved, not a chain read, and nothing there moves funds.

Recovery proof, Dec 11, 2026. A 20 test ADA campaign, 0.4 test ADA
fee shown not collected, 19.6 test ADA locked in one stream. Start
16:24 UTC, end 16:29 UTC, recovery 16:31 UTC. Nobody claimed, so the
locker recovered the full stream after the recovery time.

Recovery lock transaction, block 5517205:
[a817012655007a42c8476b5c7b5f3f0004be8f0880bea4d3796de2fe03d11066](https://preprod.cardanoscan.io/transaction/a817012655007a42c8476b5c7b5f3f0004be8f0880bea4d3796de2fe03d11066)

Recovery transaction, block 5517244, 19.6 test ADA recovered minus
the 0.262239 test ADA network fee:
[f69f2dee78095ea0eb689cb79f390e26fab71f83566d338f23fedf467de59bd1](https://preprod.cardanoscan.io/transaction/f69f2dee78095ea0eb689cb79f390e26fab71f83566d338f23fedf467de59bd1)

Multi beneficiary proof on preprod, Dec 11, 2026. One campaign locked
streams for more than one beneficiary, a beneficiary then made a
partial claim, and the locker recovered a stream after its recovery
time.

Multi beneficiary lock transaction:
[f5be7c06830af5995d4434bf5d047eee6e7095c1f9b0615987d885c0e3529e1a](https://preprod.cardanoscan.io/transaction/f5be7c06830af5995d4434bf5d047eee6e7095c1f9b0615987d885c0e3529e1a)

Partial claim transaction:
[e99f9762d23f50ce6fe04ae74e5086fed2b67de80dece7f0a2487afc1cc5adff](https://preprod.cardanoscan.io/transaction/e99f9762d23f50ce6fe04ae74e5086fed2b67de80dece7f0a2487afc1cc5adff)

Recovery transaction:
[8f92d65c2aac7ac6acef37e436c64bdca3df1edd837f17491aafc131d9802334](https://preprod.cardanoscan.io/transaction/8f92d65c2aac7ac6acef37e436c64bdca3df1edd837f17491aafc131d9802334)

Negative tests on preprod, Dec 11, 2026. A claim signed by the wrong
beneficiary was rejected by the validator, and a recovery attempted
before the recovery time was rejected by the validator. Neither
transaction moved funds.

Every ADA
stream is at least 1.5 ADA, the min UTxO floor, so no unprotected ADA
sits in a stream.

## Status

Complete for the hackathon. just build passes. just test passes:
Aiken 15 checks, off-chain 29 tests, devnet integration end to end.
just frontend serves the web app against preprod, and the same app
is hosted live at https://pace-brown-two.vercel.app. Lock, claim,
and recovery are proven on preprod with the transactions above. The
dashboard is demo data and labelled as such. The 2 percent fee is
shown in the split on preprod and not collected there, mainnet
campaigns are invoiced.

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
- `PITCH.pdf` the pitch deck, `PITCH.md` the same words in markdown

Licence: Apache-2.0, see LICENSE.

Scaffolded with cardano-init. ContractsLibrary is a preview release and
not audited, so Pace pins version 0.2.0 in both the Aiken and npm
dependencies.
