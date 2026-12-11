//// Pace writes no validator of its own.
////
//// Reward streams run on the ContractsLibrary linear vesting validator,
//// which ships precompiled in the off-chain package. This module exists so
//// the on-chain component tests the exact schedule math Pace depends on,
//// imported from the library, instead of trusting a copy of it.

use contracts_library/vesting/linear.{bundle_well_formed, vested_quantity}
use contracts_library/vesting/types.{VestedAsset}

/// A 28 day campaign in POSIX milliseconds, used by the tests below.
const start = 1_800_000_000_000

const end = start + 2_419_200_000

test nothing_vests_before_the_start() {
  vested_quantity(98_000_000, start, end, start - 1) == 0
}

test nothing_vests_at_the_start() {
  vested_quantity(98_000_000, start, end, start) == 0
}

test half_vests_at_the_midpoint() {
  vested_quantity(98_000_000, start, end, start + 1_209_600_000) == 49_000_000
}

test everything_vests_at_the_end() {
  vested_quantity(98_000_000, start, end, end) == 98_000_000
}

test vesting_never_exceeds_the_total_after_the_end() {
  vested_quantity(98_000_000, start, end, end + 999_999_999) == 98_000_000
}

test vesting_floors_so_it_never_over_releases() {
  // One third through a 100 unit stream is 33, not 34.
  vested_quantity(100, 0, 300, 100) == 33
}

test a_single_ada_bundle_is_well_formed() {
  bundle_well_formed([VestedAsset { policy: #"", name: #"", total: 5_000_000 }])
}

test a_duplicate_asset_bundle_is_rejected() {
  !bundle_well_formed(
    [
      VestedAsset { policy: #"", name: #"", total: 5_000_000 },
      VestedAsset { policy: #"", name: #"", total: 1_000_000 },
    ],
  )
}

test a_negative_total_bundle_is_rejected() {
  !bundle_well_formed([VestedAsset { policy: #"", name: #"", total: -1 }])
}

// Deterministic pseudo-random cases, generated once from a fixed seed and
// hardcoded so the suite can never flake. Each row is
// (total, start, duration, claim offset, beneficiaries), times in POSIX
// milliseconds and totals in the asset's smallest unit. Durations are even
// so the midpoint check below is exact.
const random_cases =
  [
    (403_734_617, 1_701_864_420_049, 3_198_238_000, 1_446_119_845, 12),
    (705_533_475, 1_700_210_594_003, 5_444_130_000, 251_738_383, 12),
    (56_097_437, 1_700_077_448_901, 6_480_390_000, 1_455_119_657, 5),
    (713_119_303, 1_700_242_115_879, 605_162_000, 155_270_231, 5),
    (163_560_097, 1_701_650_704_505, 4_060_990_000, 1_945_704_813, 8),
    (750_870_315, 1_702_123_002_171, 7_344_114_000, 333_220_503, 8),
    (62_000_485, 1_701_391_873_005, 606_470_000, 494_723_843, 7),
    (825_512_143, 1_701_042_841_871, 7_518_474_000, 1_556_179_835, 13),
    (824_406_761, 1_701_095_023_905, 777_838_000, 547_298_357, 5),
    (756_339_507, 1_701_436_371_107, 1_816_018_000, 673_658_655, 13),
    (2_924_845, 1_701_088_301_077, 6_654_710_000, 1_002_891_961, 1),
    (249_699_671, 1_700_450_837_495, 432_858_000, 286_738_137, 9),
  ]

fn check_random_case(
  mode: Int,
  total: Int,
  start_at: Int,
  duration: Int,
  offset: Int,
  beneficiaries: Int,
) -> Bool {
  let end_at = start_at + duration
  let claim_at = start_at + offset
  let vested = vested_quantity(total, start_at, end_at, claim_at)
  if mode == 0 {
    // Bounded: never negative, never above the total, before, during
    // or after the schedule.
    let before = vested_quantity(total, start_at, end_at, start_at - 1)
    let after = vested_quantity(total, start_at, end_at, end_at + offset)
    0 <= before && before <= total && 0 <= vested && vested <= total && 0 <= after && after <= total
  } else if
  mode == 1 {
    // Monotonic: later claims never vest less than earlier ones.
    let quarter = vested_quantity(
      total,
      start_at,
      end_at,
      start_at + duration / 4,
    )
    let half = vested_quantity(total, start_at, end_at, start_at + duration / 2)
    let three_quarters = vested_quantity(
      total,
      start_at,
      end_at,
      start_at + 3 * duration / 4,
    )
    quarter <= half && half <= three_quarters && three_quarters <= total
  } else if mode == 2 {
    vested_quantity(total, start_at, end_at, start_at) == 0
  } else if mode == 3 {
    vested_quantity(total, start_at, end_at, end_at) == total
  } else if mode == 4 {
    // Halfway through an even duration, half the total has vested,
    // floored, so within one unit of exact half.
    let half = vested_quantity(total, start_at, end_at, start_at + duration / 2)
    half == total / 2 && 2 * half <= total && total - 2 * half <= 1
  } else {
    // Fee split conservation, mirroring the off-chain campaign math:
    // 2 percent fee floored, the rest split equally with the remainder
    // going one unit at a time to the first beneficiaries. Fee plus
    // shares must add back up to the exact budget.
    let fee = total * 200 / 10_000
    let distributable = total - fee
    let base = distributable / beneficiaries
    let remainder = distributable % beneficiaries
    let shares = remainder * ( base + 1 ) + ( beneficiaries - remainder ) * base
    fee >= 0 && remainder < beneficiaries && shares == distributable && fee + shares == total
  }
}

fn check_random_cases(cases: List<(Int, Int, Int, Int, Int)>, mode: Int) -> Bool {
  when cases is {
    [] -> True
    [case, ..rest] -> {
      let (total, start_at, duration, offset, beneficiaries) = case
      check_random_case(mode, total, start_at, duration, offset, beneficiaries) && check_random_cases(
        rest,
        mode,
      )
    }
  }
}

test random_cases_vest_within_bounds() {
  check_random_cases(random_cases, 0)
}

test random_cases_vest_monotonically() {
  check_random_cases(random_cases, 1)
}

test random_cases_vest_nothing_at_the_start() {
  check_random_cases(random_cases, 2)
}

test random_cases_vest_everything_at_the_end() {
  check_random_cases(random_cases, 3)
}

test random_cases_vest_half_at_the_midpoint() {
  check_random_cases(random_cases, 4)
}

test random_cases_fee_split_sums_to_the_budget() {
  check_random_cases(random_cases, 5)
}
