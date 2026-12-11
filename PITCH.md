# Pace

Rewards at the right pace.

Vested reward campaigns on Cardano. Taiwo John (5), Cardano DevX
Hackathon, Dec 10 to 13, 2026.

## The problem

Protocols pay rewards in one lump. Users sell at once, the price
crashes, and the campaign that was meant to grow the community ends
up hurting it. The protocol paid for loyalty and got a dump.

## The gap

Incentives and points is the weakest Cardano DeFi category in the
AlphaGrowth audit the organisers cited at kickoff, 28.8 out of 100.
Cardano has ways to hand rewards out and ways to launch tokens. It
does not have a simple way to make rewards unlock over time.

## The product

A protocol locks a campaign budget once. Pace takes a 2 percent fee,
splits the rest equally, and locks one linear vesting stream per
person using the ContractsLibrary vesting validator. Rewards unlock
in a straight line from start to end. People claim what has unlocked
whenever they like, in part or in full. After the recovery date, the
protocol can recover whatever was never claimed.

Pace writes no validator of its own. It composes the standard
ContractsLibrary contract, scaffolded with cardano-init, running
against Cardano preprod.

## Why not the alternatives

Reward distribution tools in the DripDropz style hand tokens out.
Once handed out, nothing stops an immediate sell. Pace keeps rewards
locked and releases them steadily, so holding is the default.

Launchpads in the snek.fun style create new tokens and price them on
a curve. That is a different job. Pace creates no token and sets no
price. It works with a budget a protocol already has, and it can
recover leftovers, which a launch cannot.

Building vesting from scratch means a new validator to audit. Pace
composes the library contract instead, so the risky part is already
standard.

## Customer

Cardano protocols running incentive campaigns: liquidity mining,
community rewards, testnet and mainnet participation rewards. Second
customer: DAOs and teams paying contributors over time, who want the
same steady unlock without building it themselves.

## Money

Two percent of campaign rewards, paid by the protocol, invoiced on
mainnet. A 10,000 ADA campaign pays Pace 200 ADA and shares 9,800 ADA
across beneficiaries.

Rough break even, labelled estimates only. Assume hosting, tooling
and support cost about 150 dollars a month. Assume an average
campaign of 10,000 ADA and ADA at 0.50 dollars, so one campaign earns
about 100 dollars. Break even is about two average campaigns a
month. Every campaign after that is margin, and bigger campaigns pay
proportionally more. These are estimates, not promises.

## Proven on preprod

Live web app: https://pace-brown-two.vercel.app

Lock, claim, and recovery are all proven on Cardano preprod. A 100
test ADA campaign locked 98 test ADA and claimed it back after full
vesting. A second 20 test ADA campaign locked 19.6 test ADA, nobody
claimed, and the locker recovered the full stream after the recovery
time. Transaction hashes are in the README. just build and just test
pass, Aiken 15 checks, off-chain 25 tests, devnet integration end to
end.

## Why Cardano

Native assets and low fees make many small streams practical. Each
beneficiary stream is its own UTxO, so there is no shared pool to
drain and one person claiming never blocks another. The
ContractsLibrary vesting contract gives Pace a standard, reviewed
building block instead of new validator risk.

## Roadmap

Now: ADA campaigns on preprod, lock, claim, and recover in the web
app. Next: native token rewards, weighted splits instead of equal
splits, and a campaign page protocols can share. Then mainnet launch
with the first protocol partners, fee collection in the lock
transaction, and campaign analytics showing claimed versus locked.

## Team

Taiwo John (5). Builder. Shipped FalconPerp, a quantum safe perps
DEX on Solana devnet, and Heirloom, an inheritance vault for
tokenized stocks on Base, in December 2026 hackathons. Pace is the
same pattern: one real problem, one flow that works end to end.

Repo: https://github.com/tydavid5/pace
