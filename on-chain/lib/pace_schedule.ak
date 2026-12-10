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
