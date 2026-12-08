import { useState } from "react";
import type { CreateStep, DemoAccount, DemoError, DemoSignerScheme } from "@/lib/demo";
import { DEMO_EXPLORER_CONTRACT_URL, DEMO_LIVE_URL, SIMULATED_PARAM } from "@/lib/demo";
import { MascotScene } from "../mascot-scene";
import { Disclosure } from "./chapter";
import { ArrowRightIcon, CheckIcon, CopyIcon, CrossIcon, PasskeyIcon, SendIcon, ShieldIcon, XlmIcon } from "./icons";
import { DonePill, InlineAlert, Spinner } from "./parts";
import styles from "./demo.module.css";

/** Account creation in this page view. */
export type CreatePhase = "idle" | "creating" | "error";

interface HeroProps {
  dark: boolean;
  account: DemoAccount | null;
  /** Looking for a saved account on load (latch: "Checking your existing session…"). */
  recovering: boolean;
  createPhase: CreatePhase;
  completedSteps: readonly CreateStep[];
  createError: DemoError | null;
  /** Creating is taking long (the backend waking up). */
  slowCreate: boolean;
  signingIn: boolean;
  checking: boolean;
  /** One line about sign-in or restore (e.g. no account for this passkey). */
  notice: string | null;
  /** Live demo on a host where passkeys can't work: a link to uselatch.app instead of the buttons. */
  offsite: { devHint: boolean } | null;
  /** The mock is running (e.g. "Try a simulated walkthrough"): say so plainly in the hero. */
  simulated: boolean;
  showExplorerLinks: boolean;
  /** Opened "What's post-quantum about it?" (analytics). */
  onPqExplainerOpen?: () => void;
  /** The account's signer, or (while creating) the kind being created. */
  scheme: DemoSignerScheme;
  onCreate: () => void;
  /** Create the post-quantum account: an ML-DSA-65 key in this browser instead of a passkey. */
  onCreatePq: () => void;
  onSignIn: () => void;
  onCheck: () => void;
  /** Forget this account on this device and go back to Create (the passkey stays on the device). */
  onStartOver: () => void;
}

/* "Your next few minutes" from latch's welcome panel, plus the spending-limit step. */
const NEXT_MINUTES = [
  { icon: <PasskeyIcon size={17} />, title: "Start with a passkey", detail: "Use your device to create your account." },
  { icon: <XlmIcon size={17} />, title: "Give it a little XLM", detail: "Free funds for a safe first try." },
  { icon: <ShieldIcon size={17} />, title: "Set a spending limit", detail: "Only 100 XLM can leave every 24 hours." },
  { icon: <SendIcon size={17} />, title: "Make your first move", detail: "You approve. Stellar records it." },
] as const;

const CREATE_STEPS: Record<DemoSignerScheme, readonly { id: CreateStep; label: string }[]> = {
  passkey: [
    { id: "passkey", label: "Passkey created" },
    { id: "account", label: "Creating your Smart Account" },
    { id: "signer", label: "Adding your passkey as signer" },
  ],
  mldsa: [
    { id: "passkey", label: "Post-quantum key created (ML-DSA-65)" },
    { id: "account", label: "Creating your Smart Account" },
    { id: "signer", label: "Adding your key as signer" },
  ],
};

/**
 * 01 Create, the top of the page: latch's welcome copy with the create
 * actions under it. The card on the right follows the account: what's
 * ahead, then the setup steps, then the account itself.
 */
export function Hero(props: HeroProps) {
  const { account, recovering, createPhase, offsite, scheme } = props;
  const ready = !!account;
  const creating = createPhase === "creating";
  const creatingPasskey = creating && scheme === "passkey";
  const creatingPq = creating && scheme === "mldsa";
  /** "Try again" goes on the button whose kind of account failed. */
  const failed = createPhase === "error";

  let actions;
  if (offsite) {
    actions = (
      <div className={styles.offsite}>
        <p className={styles.offsiteText}>The live demo runs on its own page, where your passkey works.</p>
        <div className={styles.cardActionsInline}>
          <a className={styles.primaryButton} href={DEMO_LIVE_URL}>
            Open the live demo
          </a>
          {/* Same page with the mock: nothing touches testnet, and the hero says so. */}
          <a className={styles.secondaryAction} href={`?${SIMULATED_PARAM}`}>
            Try a simulated walkthrough
          </a>
        </div>
        {offsite.devHint ? (
          <p className={styles.offsiteHint}>
            Local development: open the page on <code>localhost</code> (passkeys work there), or add <code>?mock</code>.
          </p>
        ) : null}
      </div>
    );
  } else if (recovering) {
    actions = (
      <p className={styles.cardMuted} role="status">
        <Spinner /> Checking your existing session…
      </p>
    );
  } else if (ready) {
    actions = (
      <div className={styles.cardActionsInline}>
        <a className={styles.primaryButton} href="#fund">
          Next: add test funds <ArrowRightIcon size={18} />
        </a>
        <button className={styles.textAction} onClick={props.onStartOver} type="button">
          Start a new account
        </button>
      </div>
    );
  } else {
    actions = (
      <div className={styles.cardActionsInline}>
        <button
          aria-busy={creatingPasskey}
          // aria-disabled, not disabled: a disabled button drops keyboard focus to <body>.
          aria-disabled={creating || props.signingIn || undefined}
          className={styles.primaryButton}
          id="create-account"
          onClick={props.onCreate}
          type="button"
        >
          {creatingPasskey ? <Spinner light /> : <PasskeyIcon size={20} />}
          {creatingPasskey ? "Setting up…" : failed && scheme === "passkey" ? "Try again" : "Create my account"}
        </button>
        <button
          aria-busy={props.signingIn}
          aria-disabled={creating || props.signingIn || undefined}
          className={styles.secondaryAction}
          onClick={props.onSignIn}
          type="button"
        >
          {props.signingIn ? <Spinner /> : null}
          {props.signingIn ? "Signing in…" : "Sign in with a passkey"}
        </button>
        <div className={styles.pqOption}>
          <button
            aria-busy={creatingPq}
            aria-disabled={creating || props.signingIn || undefined}
            className={styles.secondaryAction}
            id="create-pq-account"
            onClick={props.onCreatePq}
            type="button"
          >
            {creatingPq ? <Spinner /> : <ShieldIcon size={18} />}
            {creatingPq ? "Setting up…" : failed && scheme === "mldsa" ? "Try the post-quantum account again" : "Create a post-quantum account"}
          </button>
          <p className={styles.pqOptionText}>
            Signs with ML-DSA-65, NIST’s post-quantum signature standard, instead of a passkey. The key stays in this
            browser.
          </p>
        </div>
      </div>
    );
  }

  let card;
  if (ready) card = <AccountCard account={account} scheme={scheme} showExplorerLinks={props.showExplorerLinks} simulated={props.simulated} />;
  else if (creating) card = <CreatingCard completedSteps={props.completedSteps} scheme={scheme} simulated={props.simulated} slow={props.slowCreate} />;
  else if (createPhase === "error" && props.createError) card = <ErrorCard error={props.createError} />;
  else card = <PreviewCard />;

  return (
    <section aria-labelledby="create-title" className={styles.hero} id="create">
      <div className={styles.heroCopy}>
        {/* Mobile keeps the small mascot beside the headline. */}
        <div className={styles.heroMascotMobile}>
          <MascotScene dark={props.dark} softShadow />
        </div>
        <div className={styles.chapterHeader}>
          <p className={styles.chapterLabel}>01 · CREATE</p>
          {ready ? <DonePill /> : null}
        </div>
        {props.simulated ? (
          <p className={styles.simulatedLabel} role="note">
            Simulated, nothing is on testnet
          </p>
        ) : null}
        <p className={styles.accent}>A little curiosity. A real first step.</p>
        <h1 id="create-title" tabIndex={-1}>
          Your first Smart Account, <span className={styles.headlineAccent}>made simple.</span>
        </h1>
        <p className={styles.lede}>
          A wallet that starts with you. Create an account with a passkey, add free test funds, set a spending limit,
          and make your first move on Stellar.
        </p>
        {actions}
        {/* Phones hide the right-hand column, so the account card follows the actions there. */}
        {ready && !offsite && !recovering ? (
          <div className={`${styles.mobileOnly} ${styles.heroAccountMobile}`} data-testid="hero-account-mobile">
            <AccountCard account={account} scheme={scheme} showExplorerLinks={props.showExplorerLinks} simulated={props.simulated} />
          </div>
        ) : null}
        {props.notice ? <InlineAlert>{props.notice}</InlineAlert> : null}
        {!offsite && !ready && !creating && !recovering ? (
          <>
            <p className={styles.helper}>
              Uses your fingerprint, face or screen lock. Real network, test funds, no real money needed.
            </p>
            <div className={styles.heroExtras}>
              <button
                aria-busy={props.checking}
                aria-disabled={props.checking || props.signingIn || undefined}
                className={styles.linkButton}
                onClick={props.onCheck}
                type="button"
              >
                {props.checking ? "Checking account…" : "Check account / restore session"}
              </button>
              <Disclosure summary="What do I need?">
                A browser with passkey support, a screen lock, and access to this site on uselatch.app. Keep the passkey
                to sign in again. Testnet accounts and funds may be reset by Stellar.
              </Disclosure>
              <Disclosure onOpen={props.onPqExplainerOpen} summary="What’s post-quantum about it?">
                A large enough quantum computer could forge today’s passkey and wallet signatures. The post-quantum
                account’s only signer is an ML-DSA-65 key (NIST FIPS 204), checked on chain by Stellar’s ML-DSA support
                (Protocol 30), so every action your account approves needs a signature such a computer can’t forge.
                Two limits, said plainly: network fees are still paid by the demo’s classical key (it can’t move your
                funds), and the key lives in this browser only, so clearing site data or starting a new account loses
                it, and there is no signing in from another device.
              </Disclosure>
            </div>
          </>
        ) : null}
      </div>

      <div className={styles.heroVisual}>
        <div aria-label="Latch mascot meditating while juggling coins" className={styles.heroMascot} role="img">
          <MascotScene dark={props.dark} softShadow />
        </div>
        {card}
      </div>
    </section>
  );
}

function PreviewCard() {
  return (
    <div className={`${styles.card} ${styles.previewCard}`}>
      <h2 className={styles.cardEyebrow}>YOUR NEXT FEW MINUTES</h2>
      <ol className={styles.previewList}>
        {NEXT_MINUTES.map((step) => (
          <li key={step.title}>
            <span aria-hidden="true" className={styles.stepNumber}>
              {step.icon}
            </span>
            <span className={styles.stepText}>
              <span className={styles.stepTitle}>{step.title}</span>
              <span className={styles.stepDetail}>{step.detail}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className={styles.previewFooter}>All here, one step at a time.</p>
    </div>
  );
}

function CreatingCard({ completedSteps, scheme, simulated, slow }: { completedSteps: readonly CreateStep[]; scheme: DemoSignerScheme; simulated: boolean; slow: boolean }) {
  // The simulation makes no key, so it mustn't claim an ML-DSA one.
  const steps = simulated && scheme === "mldsa" ? CREATE_STEPS.mldsa.map((step) => (step.id === "passkey" ? { ...step, label: "Post-quantum key simulated (no key made)" } : step)) : CREATE_STEPS[scheme];
  const firstPending = steps.findIndex((step) => !completedSteps.includes(step.id));
  return (
    <div className={`${styles.card} ${styles.previewCard} ${styles.cardStack}`}>
      <div className={styles.cardHead}>
        <h2 className={styles.statusTitle}>Setting up your account</h2>
        <p className={styles.statusDetail}>
          {slow ? "Waking up the demo’s server. This can take up to 30 seconds. Keep this tab open." : "A few seconds. Keep this tab open."}
        </p>
      </div>
      <ol className={styles.progressList}>
        {steps.map((step, index) => {
          const done = completedSteps.includes(step.id);
          const active = index === firstPending;
          return (
            <li data-state={done ? "done" : active ? "active" : "waiting"} key={step.id}>
              <span className={styles.progressMark}>
                {done ? <CheckIcon size={12} /> : active ? <span aria-hidden="true" className={styles.spinner} /> : null}
              </span>
              {step.label}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function ErrorCard({ error }: { error: DemoError }) {
  const title =
    error.code === "passkey_cancelled"
      ? "We couldn’t create your passkey"
      : error.code === "passkey_exists"
        ? "You already have a passkey here"
        : error.code === "passkey_unsupported"
        ? "Passkeys aren’t available here"
        : error.code === "key_unavailable"
        ? "Your post-quantum key isn’t available"
        : error.code === "account_exists"
        ? "You already have a post-quantum account here"
        : "We couldn’t set up your account";
  const message = error.nothingHappened ? error.message.replace(/\s*Nothing was created\.$/, "") : error.message;
  return (
    <div className={`${styles.card} ${styles.previewCard} ${styles.cardStack}`} role="alert">
      <span className={styles.errorIcon}>
        <CrossIcon size={22} />
      </span>
      <div className={styles.cardHead}>
        <h2 className={styles.statusTitle}>{title}</h2>
        <p className={styles.statusDetail}>{message}</p>
      </div>
      {error.nothingHappened ? <p className={styles.reassureText}>Nothing was created. You can try again safely.</p> : null}
    </div>
  );
}

function AccountCard({
  account,
  scheme,
  showExplorerLinks,
  simulated,
}: {
  account: DemoAccount;
  scheme: DemoSignerScheme;
  showExplorerLinks: boolean;
  simulated: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(account.address);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyFailed(true);
    }
  }

  return (
    <div className={`${styles.card} ${styles.previewCard} ${styles.cardStack}`}>
      <div className={styles.cardHead}>
        <h2 className={styles.statusTitle}>Your account is ready.</h2>
        <p className={styles.statusDetail}>
          {simulated
            ? "In this simulation nothing is deployed: the address is made up and no passkey was created."
            : scheme === "mldsa"
              ? "Your account is deployed on Stellar testnet. Its only signer is your post-quantum key, which approves each action from this browser."
              : "Your account is deployed on Stellar testnet. Your passkey will approve each action."}
        </p>
      </div>
      {scheme === "mldsa" ? (
        <p className={styles.pqBadge}>
          <ShieldIcon size={15} /> {simulated ? "Post-quantum signer · simulated" : "Post-quantum signer · ML-DSA-65"}
        </p>
      ) : null}
      <div className={styles.addressBox}>
        <span className={styles.factLabel}>Your account address</span>
        <code className={styles.fullAddress}>{account.address}</code>
      </div>
      <div className={styles.cardActionsInline}>
        <button className={styles.secondaryAction} onClick={copy} type="button">
          {copied ? (
            "Copied"
          ) : (
            <>
              <CopyIcon size={16} />
              Copy address
            </>
          )}
        </button>
        {showExplorerLinks ? (
          <a className={styles.linkButton} href={`${DEMO_EXPLORER_CONTRACT_URL}/${account.address}`} rel="noreferrer" target="_blank">
            View on Stellar Expert ↗
          </a>
        ) : null}
      </div>
      {copyFailed ? <InlineAlert>Copy unavailable. Select and copy the address above.</InlineAlert> : null}
    </div>
  );
}
