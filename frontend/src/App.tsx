import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  campaignSplit,
  MIN_STREAM_LOVELACE,
  formatAdaWithUnit,
  parseAdaToLovelace,
  vestedQuantity,
} from "./vesting";
import {
  hexAddressToBech32,
  isValidTestnetAddress,
  listWallets,
  shortAddress,
  type Cip30WalletInfo,
} from "./wallet";

const VESTING_SCRIPT_ADDRESS =
  "addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq";
const WALLET_STORAGE_KEY = "pace.walletName";
const DAY_MS = 24 * 60 * 60 * 1000;

type ConnectedWallet = {
  name: string;
  address: string;
  networkId: number;
};

function toLocalInputValue(ms: number): string {
  const date = new Date(ms);
  const pad = (value: number) => String(value).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatDateTime(ms: number): string {
  return new Date(ms).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function Logo() {
  return (
    <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true">
      <rect width="34" height="34" rx="9" fill="#0e7c66" />
      <path
        d="M8 12h11M8 17h16M8 22h8"
        stroke="#ffffff"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <circle cx="25" cy="22" r="2.4" fill="#ffffff" />
    </svg>
  );
}

export default function App() {
  const [wallets, setWallets] = useState<Cip30WalletInfo[]>([]);
  const [wallet, setWallet] = useState<ConnectedWallet | null>(null);
  const [connecting, setConnecting] = useState<string | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const restoreTried = useRef(false);

  const connect = useCallback(async (info: Cip30WalletInfo) => {
    setConnecting(info.name);
    setWalletError(null);
    try {
      const api = await info.enable();
      const networkId = await api.getNetworkId();
      const used = await api.getUsedAddresses();
      const rawAddress = used[0] ?? (await api.getChangeAddress());
      if (!rawAddress) {
        throw new Error("The wallet did not return an address.");
      }
      setWallet({
        name: info.name,
        address: hexAddressToBech32(rawAddress, networkId),
        networkId,
      });
      try {
        window.localStorage.setItem(WALLET_STORAGE_KEY, info.name);
      } catch {
        // Storage can be blocked. Connecting still worked, so carry on.
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "The wallet refused the connection.";
      setWalletError(
        `Could not connect to ${info.name}. ${message} Nothing was signed or sent.`,
      );
    } finally {
      setConnecting(null);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let attempts = 0;
    const refresh = async () => {
      const found = listWallets();
      if (cancelled) return;
      setWallets(found);
      attempts += 1;
      if (!restoreTried.current && found.length > 0) {
        let savedName: string | null = null;
        try {
          savedName = window.localStorage.getItem(WALLET_STORAGE_KEY);
        } catch {
          savedName = null;
        }
        const saved = found.find((item) => item.name === savedName);
        if (!savedName) restoreTried.current = true;
        if (saved && !restoreTried.current) {
          // Only mark tried once we act on it. In dev, StrictMode mounts,
          // cleans up, and remounts, so marking tried before the async
          // check would cancel the restore and never retry it.
          restoreTried.current = true;
          try {
            const stillEnabled = await saved.isEnabled();
            if (cancelled) {
              restoreTried.current = false;
            } else if (stillEnabled) {
              await connect(saved);
            }
          } catch {
            // If the check fails, stay disconnected rather than popping
            // up a wallet prompt the person did not ask for.
          }
        }
      }
      if (attempts < 6 && !cancelled) {
        window.setTimeout(refresh, 700);
      }
    };
    void refresh();
    return () => {
      cancelled = true;
    };
  }, [connect]);

  const disconnect = () => {
    setWallet(null);
    setWalletError(null);
    setCopied(false);
    try {
      window.localStorage.removeItem(WALLET_STORAGE_KEY);
    } catch {
      // Nothing else to clean up. CIP-30 has no disconnect call.
    }
  };

  const copyAddress = async () => {
    if (!wallet) return;
    try {
      await navigator.clipboard.writeText(wallet.address);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const wrongNetwork = wallet !== null && wallet.networkId !== 0;

  return (
    <div className="page">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="Pace home">
          <Logo />
          <span>Pace</span>
        </a>
        <nav className="nav" aria-label="Main">
          <a href="#dashboard">Dashboard</a>
          <a href="#claim">Claim or recover</a>
          <a href="#create">Create campaign</a>
          <a href="#how">How it works</a>
        </nav>
        <span className="networkPill">Cardano preprod</span>
      </header>

      <main id="top">
        <section className="hero">
          <div className="heroCopy">
            <p className="eyebrow">Vested reward campaigns</p>
            <h1>Rewards at the right pace.</h1>
            <p className="lede">
              Lock a reward budget once. Each person gets a stream that
              unlocks steadily over time, and they can claim what has
              unlocked whenever they like. Anything left unclaimed can be
              recovered after the recovery date.
            </p>
            <div className="heroStats">
              <div>
                <strong>2%</strong>
                <span>fee on campaign rewards</span>
              </div>
              <div>
                <strong>Any time</strong>
                <span>to claim what has unlocked</span>
              </div>
              <div>
                <strong>No cliff</strong>
                <span>unlocking is a straight line</span>
              </div>
            </div>
          </div>

          <aside className="card walletCard" aria-label="Wallet">
            <h2>Your wallet</h2>
            {wallet ? (
              <>
                <p className="walletName">
                  Connected with <strong>{wallet.name}</strong>
                </p>
                <p className="address" title={wallet.address}>
                  {shortAddress(wallet.address)}
                </p>
                <p className={wrongNetwork ? "badge badgeWarn" : "badge badgeOk"}>
                  {wrongNetwork
                    ? `Wrong network (networkId ${wallet.networkId})`
                    : "Preprod (networkId 0)"}
                </p>
                {wrongNetwork && (
                  <p className="alert alertWarn" role="alert">
                    This wallet is on mainnet. Pace runs on Cardano preprod,
                    so switch the wallet network to preprod or testnet
                    before you create or claim anything. Nothing will be
                    sent from here while the network is wrong.
                  </p>
                )}
                <div className="buttonRow">
                  <button type="button" className="buttonGhost" onClick={copyAddress}>
                    {copied ? "Copied" : "Copy address"}
                  </button>
                  <button type="button" className="buttonGhost" onClick={disconnect}>
                    Disconnect
                  </button>
                </div>
              </>
            ) : wallets.length === 0 ? (
              <>
                <p className="muted">
                  No Cardano wallet found in this browser. Install a CIP-30
                  wallet such as Eternl, Lace or Nami, switch it to preprod,
                  then refresh this page.
                </p>
                <p className="muted small">
                  You can still look around. The dashboard below uses demo
                  data and needs no wallet.
                </p>
              </>
            ) : (
              <>
                <p className="muted">
                  Connect a preprod wallet to create a campaign or claim.
                  Pace only asks for your address here. It never asks for
                  your seed phrase.
                </p>
                <div className="walletList">
                  {wallets.map((info) => (
                    <button
                      key={info.name}
                      type="button"
                      className="walletButton"
                      disabled={connecting !== null}
                      onClick={() => void connect(info)}
                    >
                      {info.icon ? (
                        <img src={info.icon} alt="" width="22" height="22" />
                      ) : null}
                      <span>
                        {connecting === info.name
                          ? `Connecting to ${info.name}...`
                          : `Connect ${info.name}`}
                      </span>
                    </button>
                  ))}
                </div>
              </>
            )}
            {walletError && (
              <p className="alert alertError" role="alert">
                {walletError}
              </p>
            )}
          </aside>
        </section>

        <Dashboard wallet={wallet} wrongNetwork={wrongNetwork} />

        <ClaimRecover wallet={wallet} wrongNetwork={wrongNetwork} />

        <CreateCampaign wallet={wallet} wrongNetwork={wrongNetwork} />

        <section id="how" className="how">
          <h2>How it works</h2>
          <div className="steps">
            <article className="card step">
              <span className="stepNumber">1</span>
              <h3>Lock once</h3>
              <p>
                A protocol locks the full budget in one go. Pace takes a
                2 percent fee and splits the rest evenly across the people
                in the campaign.
              </p>
            </article>
            <article className="card step">
              <span className="stepNumber">2</span>
              <h3>Unlock steadily</h3>
              <p>
                Each stream sits in the ContractsLibrary vesting script and
                unlocks in a straight line from the start date to the end
                date. No custom validator sits in the middle.
              </p>
            </article>
            <article className="card step">
              <span className="stepNumber">3</span>
              <h3>Claim or recover</h3>
              <p>
                People claim what has unlocked whenever they want. After
                the recovery date, whatever is still unclaimed can go back
                to the protocol.
              </p>
            </article>
          </div>
        </section>
      </main>

      <footer className="footer">
        <p>
          Pace runs on Cardano preprod. Test ADA has no real value. Vesting
          uses the ContractsLibrary vesting script at{" "}
          <span className="mono" title={VESTING_SCRIPT_ADDRESS}>
            {shortAddress(VESTING_SCRIPT_ADDRESS)}
          </span>
          .
        </p>
      </footer>
    </div>
  );
}

function Dashboard({
  wallet,
  wrongNetwork,
}: {
  wallet: ConnectedWallet | null;
  wrongNetwork: boolean;
}) {
  const demo = useMemo(() => {
    const now = Date.now();
    return {
      now,
      start: now - 20 * DAY_MS,
      end: now + 40 * DAY_MS,
      recovery: now + 47 * DAY_MS,
      total: 1200n * 1_000_000n,
      alreadyClaimed: 180n * 1_000_000n,
    };
  }, []);
  const [scrubMs, setScrubMs] = useState(demo.now);
  const [claimPending, setClaimPending] = useState(false);
  const [claimMessage, setClaimMessage] = useState<string | null>(null);

  const earned = vestedQuantity(demo.total, demo.start, demo.end, scrubMs);
  const claimable =
    earned > demo.alreadyClaimed ? earned - demo.alreadyClaimed : 0n;
  const stillLocked = demo.total - earned;
  const percent = Number((earned * 1000n) / demo.total) / 10;
  const viewingNow = Math.abs(scrubMs - demo.now) < 60 * 60 * 1000;

  const claimDisabledReason = !wallet
    ? "Connect a preprod wallet to claim."
    : wrongNetwork
      ? "Switch your wallet to preprod to claim."
      : claimable === 0n
        ? "Nothing to claim at this point in the stream yet."
        : null;

  const onClaim = () => {
    if (claimPending || claimDisabledReason) return;
    setClaimPending(true);
    setClaimMessage(null);
    window.setTimeout(() => {
      setClaimPending(false);
      setClaimMessage(
        "Nothing was claimed. This dashboard is demo data, so there is no " +
          "real vesting UTxO behind it. Use the Claim or recover panel " +
          "below with a real stream transaction hash to claim for real.",
      );
    }, 600);
  };

  return (
    <section id="dashboard" className="section">
      <div className="sectionHead">
        <div>
          <p className="eyebrow">Dashboard</p>
          <h2>Community rewards stream</h2>
        </div>
        <span className="badge badgeDemo">Demo data</span>
      </div>
      <p className="muted sectionIntro">
        This is a worked example so you can see the numbers move. It is not
        your money and it is not read from chain. Drag the slider to preview
        the stream at any point between the start and end dates.
      </p>

      <div className="card dashboardCard">
        <div className="streamMeta">
          <div>
            <span className="metaLabel">Total stream</span>
            <strong>{formatAdaWithUnit(demo.total)}</strong>
          </div>
          <div>
            <span className="metaLabel">Already claimed</span>
            <strong>{formatAdaWithUnit(demo.alreadyClaimed)}</strong>
          </div>
          <div>
            <span className="metaLabel">Recovery date</span>
            <strong>{formatDate(demo.recovery)}</strong>
          </div>
          <div>
            <span className="metaLabel">Viewing</span>
            <strong>{viewingNow ? "Today" : formatDateTime(scrubMs)}</strong>
          </div>
        </div>

        <div className="bigNumbers">
          <div className="bigNumber">
            <span>Earned so far</span>
            <strong>{formatAdaWithUnit(earned)}</strong>
          </div>
          <div className="bigNumber bigNumberAccent">
            <span>Claimable now</span>
            <strong>{formatAdaWithUnit(claimable)}</strong>
          </div>
          <div className="bigNumber">
            <span>Still locked</span>
            <strong>{formatAdaWithUnit(stillLocked)}</strong>
          </div>
        </div>

        <div
          className="progress"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(percent)}
          aria-label="Share of the stream earned"
        >
          <div className="progressFill" style={{ width: `${percent}%` }} />
        </div>
        <p className="muted small">{percent.toFixed(1)} percent of the stream has earned.</p>

        <label className="sliderLabel" htmlFor="timeScrub">
          Preview a different moment
        </label>
        <input
          id="timeScrub"
          className="slider"
          type="range"
          min={demo.start}
          max={demo.end}
          step={60 * 60 * 1000}
          value={scrubMs}
          onChange={(event) => {
            setScrubMs(Number(event.target.value));
            setClaimMessage(null);
          }}
        />
        <div className="sliderEnds">
          <span>Starts {formatDate(demo.start)}</span>
          <button
            type="button"
            className="linkButton"
            onClick={() => setScrubMs(demo.now)}
          >
            Back to today
          </button>
          <span>Ends {formatDate(demo.end)}</span>
        </div>
        <p className="muted small">
          The slider only changes this preview. It does not move chain time
          and it does not change what a real claim would pay today.
        </p>

        <div className="claimRow">
          <button
            type="button"
            className="buttonPrimary"
            disabled={claimPending || claimDisabledReason !== null}
            onClick={onClaim}
          >
            {claimPending ? "Checking..." : `Claim ${formatAdaWithUnit(claimable)}`}
          </button>
          {claimDisabledReason && <p className="muted">{claimDisabledReason}</p>}
        </div>
        {claimMessage && (
          <p className="alert alertInfo" role="status">
            {claimMessage}
          </p>
        )}
      </div>
    </section>
  );
}

function ClaimRecover({
  wallet,
  wrongNetwork,
}: {
  wallet: ConnectedWallet | null;
  wrongNetwork: boolean;
}) {
  const defaults = useMemo(() => {
    const now = Date.now();
    return {
      start: toLocalInputValue(now - 30 * DAY_MS),
      end: toLocalInputValue(now + 30 * DAY_MS),
      recovery: toLocalInputValue(now + 37 * DAY_MS),
    };
  }, []);
  const [mode, setMode] = useState<"claim" | "recover">("claim");
  const [txHash, setTxHash] = useState("");
  const [outputIndex, setOutputIndex] = useState("0");
  const [beneficiary, setBeneficiary] = useState("");
  const [locker, setLocker] = useState("");
  const [total, setTotal] = useState("");
  const [alreadyClaimed, setAlreadyClaimed] = useState("0");
  const [start, setStart] = useState(defaults.start);
  const [end, setEnd] = useState(defaults.end);
  const [recovery, setRecovery] = useState(defaults.recovery);
  const [errors, setErrors] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const totalLovelace = parseAdaToLovelace(total);
  const claimedLovelace = parseAdaToLovelace(alreadyClaimed);
  const startMs = Date.parse(start);
  const endMs = Date.parse(end);
  const recoveryMs = Date.parse(recovery);
  const claimableNow =
    totalLovelace !== null &&
    claimedLovelace !== null &&
    !Number.isNaN(startMs) &&
    !Number.isNaN(endMs)
      ? (() => {
          const vested = vestedQuantity(totalLovelace, startMs, endMs, Date.now());
          return vested > claimedLovelace ? vested - claimedLovelace : 0n;
        })()
      : null;

  const disabledReason = !wallet
    ? "Connect a preprod wallet first."
    : wrongNetwork
      ? "Switch your wallet to preprod first."
      : mode === "claim" && claimableNow === 0n
        ? "Nothing has vested beyond what was already claimed yet."
        : mode === "recover" && !Number.isNaN(recoveryMs) && Date.now() < recoveryMs
          ? "Recovery date has not passed yet."
          : null;

  const validate = (): string[] => {
    const found: string[] = [];
    if (!/^[0-9a-fA-F]{64}$/.test(txHash.trim()))
      found.push("Vesting transaction hash must be 64 hex characters.");
    if (!/^\d+$/.test(outputIndex.trim()))
      found.push("Output index must be a whole number, zero or more.");
    if (!isValidTestnetAddress(beneficiary.trim()))
      found.push("Beneficiary must be a valid preprod address starting with addr_test1.");
    if (!isValidTestnetAddress(locker.trim()))
      found.push("Locker must be a valid preprod address starting with addr_test1.");
    if (totalLovelace === null || totalLovelace <= 0n)
      found.push("Enter the original stream total in ADA.");
    else if (totalLovelace < MIN_STREAM_LOVELACE)
      found.push("Stream total must be at least 1.5 ADA, the min UTxO floor.");
    if (claimedLovelace === null || claimedLovelace < 0n)
      found.push("Enter already claimed in ADA, zero if this is the first claim.");
    else if (totalLovelace !== null && claimedLovelace >= totalLovelace)
      found.push("Already claimed must be less than the stream total.");
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || Number.isNaN(recoveryMs))
      found.push("Pick start, end, and recovery dates.");
    else if (!(startMs < endMs && endMs < recoveryMs))
      found.push("Dates must run start, then end, then recovery.");
    // Wallet credential match is checked in the transaction builder,
    // so the same payment credential with a different stake part works.
    return found;
  };

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (pending || disabledReason) return;
    const found = validate();
    setErrors(found);
    setMessage(null);
    if (
      found.length > 0 ||
      !wallet ||
      totalLovelace === null ||
      claimedLovelace === null
    )
      return;
    setPending(true);
    try {
      const tx = await import("./tx");
      const input = {
        walletName: wallet.name,
        walletAddress: wallet.address,
        vestingTxHash: txHash.trim(),
        vestingOutputIndex: Number(outputIndex),
        beneficiaryAddress: beneficiary.trim(),
        lockerAddress: locker.trim(),
        totalLovelace,
        alreadyClaimedLovelace: claimedLovelace,
        startTime: startMs,
        endTime: endMs,
        recoveryTime: recoveryMs,
      };
      if (mode === "claim") {
        const result = await tx.claimStream(input);
        setMessage(
          `Claim submitted on preprod. Transaction ${result.txHash}. ` +
            `Claimed about ${formatAdaWithUnit(result.claimableLovelace)} of vested rewards. ` +
            "Update already claimed before claiming again.",
        );
      } else {
        const result = await tx.recoverStream(input);
        setMessage(
          `Recovery submitted on preprod. Transaction ${result.txHash}. ` +
            `Recovered the remaining ${formatAdaWithUnit(result.remainingLovelace)}.`,
        );
      }
    } catch (error) {
      const text = error instanceof Error ? error.message : "The transaction failed.";
      setMessage(`Not submitted. ${text}`);
    } finally {
      setPending(false);
    }
  };

  return (
    <section id="claim" className="section">
      <div className="sectionHead">
        <div>
          <p className="eyebrow">Real streams</p>
          <h2>Claim or recover</h2>
        </div>
        <span className="badge badgeOk">Preprod, real transaction</span>
      </div>
      <p className="muted sectionIntro">
        This panel is separate from the demo dashboard above. Enter a real
        vesting stream from a locked campaign: the lock transaction hash and
        output index, both addresses, the original total, what was already
        claimed, and the three dates exactly as locked. Pace checks the
        output is at the vesting script and still holds total minus already
        claimed before building anything. Chain reads go through Koios
        preprod, no API key needed.
      </p>
      <form className="card formCard" onSubmit={onSubmit} noValidate>
        <div className="buttonRow" role="group" aria-label="Claim or recover">
          <button
            type="button"
            className={mode === "claim" ? "buttonPrimary" : "buttonGhost"}
            onClick={() => { setMode("claim"); setMessage(null); setErrors([]); }}
          >
            Claim as beneficiary
          </button>
          <button
            type="button"
            className={mode === "recover" ? "buttonPrimary" : "buttonGhost"}
            onClick={() => { setMode("recover"); setMessage(null); setErrors([]); }}
          >
            Recover as locker
          </button>
        </div>

        <label htmlFor="vestingTxHash">Vesting transaction hash</label>
        <input
          id="vestingTxHash"
          type="text"
          value={txHash}
          onChange={(event) => setTxHash(event.target.value)}
          placeholder="64 hex characters, from the lock or last partial claim"
          autoComplete="off"
          spellCheck={false}
        />
        <div className="fieldGrid">
          <div>
            <label htmlFor="vestingOutputIndex">Output index</label>
            <input
              id="vestingOutputIndex"
              type="text"
              inputMode="numeric"
              value={outputIndex}
              onChange={(event) => setOutputIndex(event.target.value)}
              autoComplete="off"
            />
          </div>
          <div>
            <label htmlFor="streamTotal">Original stream total in ADA</label>
            <input
              id="streamTotal"
              type="text"
              inputMode="decimal"
              value={total}
              onChange={(event) => setTotal(event.target.value)}
              placeholder="98"
              autoComplete="off"
            />
          </div>
          <div>
            <label htmlFor="alreadyClaimed">Already claimed in ADA</label>
            <input
              id="alreadyClaimed"
              type="text"
              inputMode="decimal"
              value={alreadyClaimed}
              onChange={(event) => setAlreadyClaimed(event.target.value)}
              autoComplete="off"
            />
          </div>
        </div>
        <label htmlFor="beneficiaryAddress">Beneficiary address</label>
        <input
          id="beneficiaryAddress"
          type="text"
          value={beneficiary}
          onChange={(event) => setBeneficiary(event.target.value)}
          placeholder="addr_test1..."
          autoComplete="off"
          spellCheck={false}
        />
        {wallet && (
          <button
            type="button"
            className="linkButton"
            onClick={() =>
              mode === "claim" ? setBeneficiary(wallet.address) : setLocker(wallet.address)
            }
          >
            Use connected wallet as {mode === "claim" ? "beneficiary" : "locker"}
          </button>
        )}
        <label htmlFor="lockerAddress">Locker address</label>
        <input
          id="lockerAddress"
          type="text"
          value={locker}
          onChange={(event) => setLocker(event.target.value)}
          placeholder="addr_test1..."
          autoComplete="off"
          spellCheck={false}
        />
        <div className="fieldGrid">
          <div>
            <label htmlFor="claimStart">Start date as locked</label>
            <input id="claimStart" type="datetime-local" value={start} onChange={(event) => setStart(event.target.value)} />
          </div>
          <div>
            <label htmlFor="claimEnd">End date as locked</label>
            <input id="claimEnd" type="datetime-local" value={end} onChange={(event) => setEnd(event.target.value)} />
          </div>
          <div>
            <label htmlFor="claimRecovery">Recovery date as locked</label>
            <input id="claimRecovery" type="datetime-local" value={recovery} onChange={(event) => setRecovery(event.target.value)} />
          </div>
        </div>
        {mode === "claim" && claimableNow !== null && (
          <p className="hint">
            Claimable right now by these numbers: {formatAdaWithUnit(claimableNow)}.
            The chain decides the final amount at signing time.
          </p>
        )}
        {errors.length > 0 && (
          <div className="alert alertError" role="alert">
            <p>Fix these first:</p>
            <ul>
              {errors.map((error, index) => (
                <li key={`${index}-${error}`}>{error}</li>
              ))}
            </ul>
          </div>
        )}
        <button
          type="submit"
          className="buttonPrimary"
          disabled={pending || disabledReason !== null}
        >
          {pending
            ? "Checking..."
            : mode === "claim"
              ? "Claim vested rewards"
              : "Recover remaining rewards"}
        </button>
        {disabledReason && <p className="muted">{disabledReason}</p>}
        {message && (
          <p className="alert alertInfo" role="status">
            {message}
          </p>
        )}
      </form>
    </section>
  );
}


function CreateCampaign({
  wallet,
  wrongNetwork,
}: {
  wallet: ConnectedWallet | null;
  wrongNetwork: boolean;
}) {
  const defaults = useMemo(() => {
    const now = Date.now();
    return {
      start: toLocalInputValue(now + DAY_MS),
      end: toLocalInputValue(now + 31 * DAY_MS),
      recovery: toLocalInputValue(now + 38 * DAY_MS),
    };
  }, []);

  const [name, setName] = useState("");
  const [budget, setBudget] = useState("10000");
  const [beneficiaries, setBeneficiaries] = useState("");
  const [start, setStart] = useState(defaults.start);
  const [end, setEnd] = useState(defaults.end);
  const [recovery, setRecovery] = useState(defaults.recovery);
  const [errors, setErrors] = useState<string[]>([]);
  const [submitPending, setSubmitPending] = useState(false);
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);

  const people = useMemo(
    () =>
      beneficiaries
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length > 0),
    [beneficiaries],
  );
  const budgetLovelace = parseAdaToLovelace(budget);
  const split =
    budgetLovelace !== null && budgetLovelace > 0n
      ? campaignSplit(budgetLovelace, people.length)
      : null;

  const validate = (): string[] => {
    const found: string[] = [];
    if (name.trim().length === 0) found.push("Give the campaign a name.");
    if (budgetLovelace === null) {
      found.push("Enter the budget in ADA, with at most 6 decimal places.");
    } else if (budgetLovelace <= 0n) {
      found.push("The budget must be more than zero.");
    }
    if (people.length === 0) {
      found.push("Add at least one beneficiary address, one per line.");
    }
    const seen = new Set<string>();
    for (const person of people) {
      const key = person.toLowerCase();
      if (seen.has(key)) {
        found.push(`This address appears more than once: ${shortAddress(person)}`);
      }
      seen.add(key);
      if (!isValidTestnetAddress(person)) {
        found.push(
          `Not a valid preprod address (it should start with addr_test1): ${shortAddress(person)}`,
        );
      }
    }
    const startMs = Date.parse(start);
    const endMs = Date.parse(end);
    const recoveryMs = Date.parse(recovery);
    if (Number.isNaN(startMs)) found.push("Pick a start date.");
    if (Number.isNaN(endMs)) found.push("Pick an end date.");
    if (Number.isNaN(recoveryMs)) found.push("Pick a recovery date.");
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs <= startMs) {
      found.push("The end date must be after the start date.");
    }
    if (!Number.isNaN(endMs) && !Number.isNaN(recoveryMs) && recoveryMs <= endMs) {
      found.push("The recovery date must be after the end date.");
    }
    if (!Number.isNaN(endMs) && endMs <= Date.now()) {
      found.push("The end date is in the past. Rewards would already be fully unlocked.");
    }
    if (!Number.isNaN(recoveryMs) && recoveryMs <= Date.now()) {
      found.push("The recovery date is in the past. You could recover rewards straight away.");
    }
    if (
      split &&
      people.length > 0 &&
      split.shares.some((share) => share < MIN_STREAM_LOVELACE)
    ) {
      found.push(
        "Budget too small: every stream must be at least 1.5 ADA, the min UTxO floor.",
      );
    }
    if (wrongNetwork) {
      found.push("Your wallet is on mainnet. Switch it to preprod first.");
    }
    return found;
  };

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitPending) return;
    const found = validate();
    if (!wallet) found.push("Connect a preprod wallet to lock a campaign.");
    setErrors(found);
    setSubmitMessage(null);
    if (found.length > 0 || !wallet || budgetLovelace === null) return;
    setSubmitPending(true);
    try {
      const { lockCampaign } = await import("./tx");
      const result = await lockCampaign({
        walletName: wallet.name,
        lockerAddress: wallet.address,
        beneficiaryAddresses: people,
        totalBudgetLovelace: budgetLovelace,
        startTime: Date.parse(start),
        endTime: Date.parse(end),
        recoveryTime: Date.parse(recovery),
      });
      setSubmitMessage(
        `Campaign locked on preprod. Transaction ${result.txHash}. ` +
          `Streams hold ${formatAdaWithUnit(result.distributable)} in total. ` +
          `The Pace fee of ${formatAdaWithUnit(result.fee)} stays with you ` +
          "in this testnet build and is invoiced on mainnet campaigns.",
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "The transaction failed.";
      setSubmitMessage(`Not submitted. ${message}`);
    } finally {
      setSubmitPending(false);
    }
  };

  return (
    <section id="create" className="section">
      <div className="sectionHead">
        <div>
          <p className="eyebrow">For protocols</p>
          <h2>Create a campaign</h2>
        </div>
      </div>
      <p className="muted sectionIntro">
        Set the budget, the people and the dates. The split updates as you
        type, so there are no surprises about the fee.
      </p>

      <div className="createGrid">
        <form className="card formCard" onSubmit={onSubmit} noValidate>
          <label htmlFor="campaignName">Campaign name</label>
          <input
            id="campaignName"
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Community rewards, cohort one"
            autoComplete="off"
          />

          <div className="fieldGrid">
            <div>
              <label htmlFor="asset">Reward asset</label>
              <select id="asset" value="ADA" disabled>
                <option value="ADA">ADA (preprod)</option>
              </select>
              <p className="hint">ADA only for now. Amounts are entered in ADA.</p>
            </div>
            <div>
              <label htmlFor="budget">Total budget in ADA</label>
              <input
                id="budget"
                type="text"
                inputMode="decimal"
                value={budget}
                onChange={(event) => setBudget(event.target.value)}
                placeholder="10000"
                autoComplete="off"
              />
            </div>
          </div>

          <label htmlFor="beneficiaries">Beneficiary addresses</label>
          <textarea
            id="beneficiaries"
            value={beneficiaries}
            onChange={(event) => setBeneficiaries(event.target.value)}
            placeholder={"addr_test1...\naddr_test1..."}
            rows={5}
            spellCheck={false}
          />
          <p className="hint">
            One preprod address per line. Each person gets an equal stream.
          </p>

          <div className="fieldGrid">
            <div>
              <label htmlFor="startDate">Start date</label>
              <input
                id="startDate"
                type="datetime-local"
                value={start}
                onChange={(event) => setStart(event.target.value)}
              />
            </div>
            <div>
              <label htmlFor="endDate">End date</label>
              <input
                id="endDate"
                type="datetime-local"
                value={end}
                onChange={(event) => setEnd(event.target.value)}
              />
            </div>
            <div>
              <label htmlFor="recoveryDate">Recovery date</label>
              <input
                id="recoveryDate"
                type="datetime-local"
                value={recovery}
                onChange={(event) => setRecovery(event.target.value)}
              />
            </div>
          </div>
          <p className="hint">
            Unlocking runs from the start date to the end date. After the
            recovery date, unclaimed rewards can go back to you.
          </p>

          {errors.length > 0 && (
            <div className="alert alertError" role="alert">
              <p>Fix these before locking:</p>
              <ul>
                {errors.map((error, index) => (
                  <li key={`${index}-${error}`}>{error}</li>
                ))}
              </ul>
            </div>
          )}

          <button type="submit" className="buttonPrimary" disabled={submitPending}>
            {submitPending ? "Checking..." : "Lock campaign"}
          </button>
          <p className="hint">
            {wallet
              ? `Locking would be signed by ${shortAddress(wallet.address)}.`
              : "Connect a preprod wallet above before locking for real."}
          </p>
          {submitMessage && (
            <p className="alert alertInfo" role="status">
              {submitMessage}
            </p>
          )}
        </form>

        <aside className="card summaryCard" aria-label="Campaign summary">
          <h3>What each person gets</h3>
          {split && budgetLovelace !== null ? (
            <dl className="summaryList">
              <div>
                <dt>Total budget</dt>
                <dd>{formatAdaWithUnit(budgetLovelace)}</dd>
              </div>
              <div>
                <dt>Pace fee (2 percent)</dt>
                <dd>{formatAdaWithUnit(split.fee)}</dd>
              </div>
              <div>
                <dt>Shared with beneficiaries</dt>
                <dd>{formatAdaWithUnit(split.distributable)}</dd>
              </div>
              <div>
                <dt>People</dt>
                <dd>{people.length}</dd>
              </div>
              <div className="summaryTotal">
                <dt>Each person streams</dt>
                <dd>
                  {people.length > 0
                    ? formatAdaWithUnit(split.perPerson)
                    : "Add an address to see the split"}
                </dd>
              </div>
            </dl>
          ) : (
            <p className="muted">
              Enter a budget above zero and the split will show here.
            </p>
          )}
          {split && split.remainder > 0n && people.length > 0 && (
            <p className="hint">
              The split does not divide evenly, so the first{" "}
              {split.remainder.toString()} beneficiaries get one extra
              lovelace. Streams add up to the shared amount exactly.
            </p>
          )}
          <p className="hint">
            On preprod the fee is shown, not collected. It stays in your
            wallet. Mainnet campaigns are invoiced. The campaign name is
            for your own reference here, it is not stored on chain.
          </p>
          <div className="summaryNote">
            <p>
              Streams lock at the ContractsLibrary vesting script on
              preprod:
            </p>
            <p className="mono small" title={VESTING_SCRIPT_ADDRESS}>
              {shortAddress(VESTING_SCRIPT_ADDRESS)}
            </p>
            <p className="hint">
              Each person can claim what has unlocked at any time. There is
              no cliff.
            </p>
          </div>
        </aside>
      </div>
    </section>
  );
}
