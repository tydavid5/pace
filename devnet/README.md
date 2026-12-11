# Devnet, Yaci DevKit

[Yaci DevKit](https://devkit.yaci.xyz) runs a private Cardano **devnet** on your
machine: a local node plus the **Yaci Store** indexer, which exposes a
**Blockfrost-compatible API** (`http://localhost:8080/api/v1/`). You deploy and
exercise your contracts against it end-to-end, no public testnet, no real
funds. A built-in faucet tops up test wallets on demand.

It is a development/testing tool, never deployed, which is why it fills the
**devnet** role rather than infrastructure.

## Tasks

| Command | What it does |
|---|---|
| `just test` | **Self-contained.** Spins up a throwaway devnet, runs the integration test against it, then tears it down, one command, no `just dev` first. If `yaci-devkit` isn't installed, it skips and passes (so CI without it stays green). |
| `just dev` | Start a **persistent** devnet (for iterating on transactions with the off-chain `create`/`redeem`) and write its connection details into `../.env`. Long-running, Ctrl-C to stop. |
| `just clean` | Stop the devnet and clear the connection details from `../.env`. |
| `just build` | No-op (a devnet has nothing to build). |

`just test` drives the devnet lifecycle in `scripts/devnet-test.sh` (start →
wait until the chain is advancing and the faucet can fund an address → run
`integration.test.mjs` → always tear down). `just dev` is only for interactive
work where you want a devnet to stay up.

## How off-chain connects to it

`just dev` writes the standard connection keys into the shared `../.env`:

```
INDEXER_URL=http://localhost:8080/api/v1/
INDEXER_PORT=8080
YACI_ADMIN_URL=http://localhost:10000
```

Off-chain components read `INDEXER_URL` and, when it is set, talk to this local
devnet (MeshJS uses its `YaciProvider`); when it is absent they fall back to a
public provider (Demeter's Blockfrost-compatible API). Nothing about the off-chain code is
Yaci-specific, it just reacts to the presence of `INDEXER_URL`. This is the
interface contract's connection seam, owned by whichever component provisions a
local endpoint.

## Installing Yaci DevKit

`just dev` uses the npm-distributed CLI:

```bash
npm install -g @bloxbean/yaci-devkit
```

Prefer the Docker distribution? Download it and replace the last line of the
`dev` recipe with the devkit directory's `./bin/devkit.sh start`. See the
[DevKit docs](https://devkit.yaci.xyz/introduction) for both paths.

On first run Yaci downloads its components (cardano-node, Yaci Store,
Ogmios, Yano) from GitHub releases into `~/.yaci-cli`. Behind a proxy that
only some tools honour, that download can fail with an SSL error even though
the network is fine. Pre-download the same release archives with `curl`,
which honours the usual proxy environment variables, into the paths Yaci
expects, and the next run extracts and uses them:

```bash
mkdir -p ~/.yaci-cli/cardano-node ~/.yaci-cli/components/store \
  ~/.yaci-cli/components/ogmios ~/.yaci-cli/components/yano
curl -fL -o ~/.yaci-cli/cardano-node/cardano-node.tar.gz \
  https://github.com/IntersectMBO/cardano-node/releases/download/11.0.1/cardano-node-11.0.1-linux-amd64.tar.gz
curl -fL -o ~/.yaci-cli/components/store/yaci-store-n2c.zip \
  https://github.com/bloxbean/yaci-store/releases/download/rel-native-2.0.7/yaci-store-2.0.7-linux-x64-n2c.zip
curl -fL -o ~/.yaci-cli/components/store/yaci-store-all.zip \
  https://github.com/bloxbean/yaci-store/releases/download/rel-native-2.0.7/yaci-store-2.0.7-linux-x64-all.zip
curl -fL -o ~/.yaci-cli/components/ogmios/ogmios.zip \
  https://github.com/CardanoSolutions/ogmios/releases/download/v7.0.0/ogmios-v7.0.0-x86_64-linux.zip
curl -fL -o ~/.yaci-cli/components/yano/yano-native.zip \
  https://github.com/bloxbean/yano/releases/download/v0.1.0-pre17/yano-native-0.1.0-pre17-linux-x64.zip
```

Those versions match Yaci DevKit 0.12.0. If you upgrade DevKit, use the
versions in its `config/download.properties` instead. The test script also
pins `YACI_CLI_HOME` to `$HOME/.yaci-cli` and prefers the IPv4 stack, so
containers where `$HOME` differs from the passwd home, or where localhost
resolves to an answering IPv6 address, still start the devnet. Yaci Store is
a child process and needs the same IPv4 flag, with no config option to pass
it, so on such a machine wrap its binaries once:

```bash
cd ~/.yaci-cli/components/store
for n in yaci-store-n2c yaci-store-all; do
  mv "$n" "$n.real"
  printf '#!/bin/sh\nexec "$(dirname "$0")/%s.real" -Djava.net.preferIPv4Stack=true "$@"\n' "$n" > "$n"
  chmod +x "$n"
done
```

Without that, Store connects to the node and drops instantly, never syncs,
and the integration test times out waiting for the indexer. A DevKit
download with `--overwrite` restores the plain binaries, so redo the wrap
after upgrading on an affected machine. On a normal machine none of this
is needed, the first run downloads everything itself.

## Funding test wallets

Inside the running devnet shell you can top up any address:

```
devnet:default> topup addr_test1... 1000
```

or fund programmatically from off-chain via the admin API at `YACI_ADMIN_URL`
(MeshJS: `await provider.addressTopup(address, lovelace)`).

## Extending the test

`integration.test.mjs` is dependency-free (Node's built-in `fetch`). It checks
that the devnet serves protocol parameters and that the on-chain blueprint (if
built) loads. Grow it into real deploy/spend round-trips as your protocol takes
shape, add a `package.json` and a richer test runner if you outgrow plain Node.
