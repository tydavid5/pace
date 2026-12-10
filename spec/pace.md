# Pace specification

## Problem

Protocols pay rewards in one lump. Users sell at once, the price crashes,
and the campaign that was meant to grow the protocol hurts it instead.

## Product

Pace lets a protocol lock campaign rewards once and release them over time.
Each beneficiary gets one linear vesting stream. Rewards unlock steadily,
the beneficiary claims what has unlocked at any time, and anything still
unclaimed after the recovery date can go back to the protocol.

## How a campaign works

1. The protocol sets a budget, a list of beneficiary addresses, a start
   date, an end date, and a recovery date after the end.
2. Pace takes a 2 percent fee from the budget. The rest is split equally
   across beneficiaries.
3. One transaction locks one vesting stream per beneficiary at the
   ContractsLibrary linear vesting script address, with the beneficiary,
   the locker, the amount, and the three dates in the datum.
4. From the start date, each stream unlocks in a straight line to the end
   date. A claim pays out what has unlocked minus what was already claimed,
   and leaves the rest locked in a continuing output with the same datum.
5. After the recovery date, the locker can recover whatever remains.

## What Pace does not build

Pace writes no validator. The vesting validator, datum format, and lock,
claim, and cancel transaction builders come from ContractsLibrary
(`@contracts-library/meshjs` 0.2.0, Aiken library v0.2.0). The on-chain
component tests the library schedule math Pace depends on. It builds an
empty blueprint on purpose.

## Invariants

- Nothing is claimable at or before the start date.
- Everything is claimable at or after the end date.
- Claimable amount never goes backwards and never exceeds the stream total.
- Recovery is only possible after the recovery date, which is always after
  the end date, so unvested rewards can never be pulled back.
- Fee plus distributable amount always equals the budget. Split shares
  always add back up to the distributable amount.
- A duplicate beneficiary is rejected, so nobody gets a double stream by
  accident.
- A campaign where any beneficiary would receive zero is rejected before
  anything is locked.

## Money

Pace charges 2 percent of campaign rewards, paid by the protocol. A
10,000 ADA campaign pays 200 ADA. On preprod the fee is shown in the split
and stays with the protocol wallet. Mainnet campaigns invoice it.

## Honest limits

- ADA rewards only in this build. Native token rewards use the same datum
  shape and are next.
- Equal splits only. Weighted splits are next.
- The dashboard demo data is labelled as demo data. Real stream data needs
  a provider key to read vesting UTxOs from preprod.
- ContractsLibrary is a preview release and not audited. Script hashes can
  change between 0.x versions. Pace pins 0.2.0 everywhere.
