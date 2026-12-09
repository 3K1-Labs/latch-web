"use client";

import { useEffect, useRef, useState, type CSSProperties, type HTMLAttributes, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Artwork, type ArtworkName } from "./landing-artwork";
import { landingAssets } from "./landing-assets";
import s from "./landing-interactive.module.css";
import page from "./landing-page.module.css";

/*
 * Interactive artwork for the landing page.
 *
 * One rule drives every scene: with a mouse, a scene is "on" while it is hovered; on touch screens it turns on when it
 * scrolls into view, and a tap replays it. Taps also work on every clickable detail (toggles, copy, bell, banner).
 * "Reduce motion" is handled by the page-wide rule in landing-page.module.css (states still change, without motion).
 */

const MOUSE_QUERY = "(hover: hover) and (pointer: fine)";
const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(" ");
const vars = (values: Record<string, string | number>) => values as CSSProperties;

function useScene<T extends HTMLElement>({ scope }: { scope?: "article" } = {}) {
  const ref = useRef<T>(null);
  const [on, setOn] = useState(false);

  useEffect(() => {
    const node = ref.current;
    const target = (scope === "article" ? node?.closest("article") : node) as HTMLElement | null;
    if (!target) return;

    if (matchMedia(MOUSE_QUERY).matches) {
      const enter = () => setOn(true);
      const leave = () => setOn(false);
      target.addEventListener("pointerenter", enter);
      target.addEventListener("pointerleave", leave);
      return () => {
        target.removeEventListener("pointerenter", enter);
        target.removeEventListener("pointerleave", leave);
      };
    }

    const observer = new IntersectionObserver(([entry]) => setOn(entry.intersectionRatio >= 0.55), { threshold: [0, 0.55] });
    observer.observe(target);
    const tap = (event: Event) => {
      if ((event.target as HTMLElement).closest("button")) return; // a control inside the scene, not a replay
      setOn((value) => !value);
    };
    target.addEventListener("click", tap);
    return () => {
      observer.disconnect();
      target.removeEventListener("click", tap);
    };
  }, [scope]);

  return [ref, on] as const;
}

/** Calls `onFirstView` once, the first time the element is mostly on screen, on touch screens only. */
function useTouchIntro<T extends HTMLElement>(onFirstView: () => void) {
  const ref = useRef<T>(null);
  const callback = useRef(onFirstView);
  useEffect(() => {
    callback.current = onFirstView;
  });
  useEffect(() => {
    const node = ref.current;
    if (!node || matchMedia(MOUSE_QUERY).matches) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.intersectionRatio < 0.6) return;
      observer.disconnect();
      callback.current();
    }, { threshold: [0, 0.6] });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return ref;
}

/** A flag that switches itself off again after `ms`. Calling `fire` again restarts it. */
function usePulse(ms: number) {
  const [count, setCount] = useState(0);
  const [active, setActive] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const fire = () => {
    clearTimeout(timer.current);
    setCount((value) => value + 1);
    setActive(true);
    timer.current = setTimeout(() => setActive(false), ms);
  };
  return { active, count, fire };
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Region copies of flat artwork                                                                                       */
/* ------------------------------------------------------------------------------------------------------------------ */

type Rect = { x: number; y: number; w: number; h: number };
const circle = (centreX: number, centreY: number, diameter: number): Rect => ({ x: centreX - diameter / 2, y: centreY - diameter / 2, w: diameter, h: diameter });
const pct = (value: number) => `${+(value * 100).toFixed(3)}%`;

function placement(name: ArtworkName, rect: Rect, within?: Rect): CSSProperties {
  const { width, height } = landingAssets[name];
  const area = within ?? { x: 0, y: 0, w: width, h: height };
  return { left: pct((rect.x - area.x) / area.w), top: pct((rect.y - area.y) / area.h), width: pct(rect.w / area.w), height: pct(rect.h / area.h) };
}

/**
 * A copy of one region of a flat PNG laid exactly over the original (percentages, so it scales with it). The CSS keeps
 * it transparent at rest, so the original always shows; it becomes visible only while it reacts.
 */
function RegionCopy({ name, rect, within, className, style }: { name: ArtworkName; rect: Rect; within?: Rect; className: string; style?: CSSProperties }) {
  const { width, height } = landingAssets[name];
  return (
    <span
      className={className}
      style={{
        ...placement(name, rect, within),
        backgroundImage: `url(/landing-assets/${name})`,
        backgroundSize: `${pct(width / rect.w)} ${pct(height / rect.h)}`,
        backgroundPosition: `${rect.w === width ? 0 : pct(rect.x / (width - rect.w))} ${rect.h === height ? 0 : pct(rect.y / (height - rect.h))}`,
        ...style,
      }}
    />
  );
}

/** An empty, positioned box on top of a flat PNG (a hit area or a patch). */
function Zone({ name, rect, within, className, children, ...rest }: { name: ArtworkName; rect: Rect; within?: Rect; className: string; children?: ReactNode } & Omit<HTMLAttributes<HTMLSpanElement>, "className" | "style">) {
  return (
    <span className={className} style={placement(name, rect, within)} {...rest}>
      {children}
    </span>
  );
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* The phone in "Send, add, swap and receive funds"                                                                    */
/* ------------------------------------------------------------------------------------------------------------------ */

const PHONE: ArtworkName = "phone.png";
// Positions measured on phone.png (446 x 530).
const ACTIONS = [
  { label: "Fund", x: 93.5 },
  { label: "Send", x: 178.8 },
  { label: "Receive", x: 264 },
  { label: "Swap", x: 349.5 },
] as const;
const ACTION_Y = 342;
const ACTION_DIAMETER = 66;
const AVATAR = circle(58, 98, 36);
const BELL = circle(385, 98, 40);
const COPY_ZONE: Rect = { x: 182, y: 92, w: 30, h: 30 };
const COPY_ICON: Rect = { x: 187, y: 98, w: 20, h: 19 };
const BALANCE_ZONE: Rect = { x: 120, y: 174, w: 204, h: 110 };
const BALANCE_PATCH: Rect = { x: 122, y: 203, w: 200, h: 80 };
const EYE_PATCH: Rect = { x: 174, y: 180, w: 20, h: 20 };
const BANNER: Rect = { x: 41, y: 446, w: 364, h: 84 };
const BANNER_PATCH: Rect = { x: 37, y: 443, w: 372, h: 87 }; // a little larger than the banner, to cover its anti-aliased edge
const BANNER_CLOSE = circle(381, 469, 26);
const SCREEN: Rect = { x: 20, y: 0, w: 406, h: 530 };

export function WalletPhone({ className }: { className?: string }) {
  const [balanceHidden, setBalanceHidden] = useState(false);
  const [bannerGone, setBannerGone] = useState(false);
  const copied = usePulse(1500);
  const ring = usePulse(1000);
  const actionPulses = [usePulse(520), usePulse(520), usePulse(520), usePulse(520)];
  const bannerTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(bannerTimer.current), []);

  // The live send flow: it plays by itself while the phone is on screen, and anyone can take over by tapping.
  const [flow, setFlow] = useState<FlowStep | null>(null);
  const [amount, setAmount] = useState("");
  const [autoTap, setAutoTap] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const autoTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const takenOver = useRef(false);
  const stopAuto = () => {
    autoTimers.current.forEach(clearTimeout);
    autoTimers.current = [];
    setAutoTap(null);
  };

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const later = (ms: number, fn: () => void) => autoTimers.current.push(setTimeout(fn, ms));
    const tap = (id: string, then: () => void) => {
      setAutoTap(id);
      later(260, () => {
        setAutoTap(null);
        then();
      });
    };
    const play = () => {
      if (takenOver.current) return;
      let t = 0;
      const at = (ms: number, fn: () => void) => later((t += ms), fn);
      at(0, () => tap("send", () => {
        actionPulses[1].fire();
        setAmount("");
        setFlow("amount");
      }));
      for (const digit of ["1", "2", "5"]) at(digit === "1" ? 900 : 240, () => setAmount((value) => value + digit));
      at(800, () => tap("continue", () => setFlow("review")));
      at(1700, () => tap("approve", () => setFlow("passkey")));
      at(1600, () => setFlow("sent"));
      at(2400, () => tap("done", () => setFlow(null)));
      at(5200, play); // and again, while it's on screen
    };
    const observer = new IntersectionObserver(([entry]) => {
      autoTimers.current.forEach(clearTimeout);
      autoTimers.current = [];
      if (entry.intersectionRatio >= 0.55) {
        autoTimers.current.push(setTimeout(play, 900));
      } else {
        takenOver.current = false; // a later visit plays again
        setFlow(null);
        setAutoTap(null);
      }
    }, { threshold: [0, 0.55] });
    observer.observe(node);
    // Any real tap or click on the phone takes over from the autoplay.
    const takeOver = (event: PointerEvent) => {
      if (!event.isTrusted) return;
      takenOver.current = true;
      autoTimers.current.forEach(clearTimeout);
      autoTimers.current = [];
      setAutoTap(null);
    };
    node.addEventListener("pointerdown", takeOver);
    return () => {
      observer.disconnect();
      node.removeEventListener("pointerdown", takeOver);
      autoTimers.current.forEach(clearTimeout);
    };
    // actionPulses are stable per render order; the effect only wires the observer once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openSend = () => {
    stopAuto();
    setAmount("");
    setFlow("amount");
  };

  const dismissBanner = () => {
    if (bannerGone) return;
    setBannerGone(true);
    clearTimeout(bannerTimer.current);
    bannerTimer.current = setTimeout(() => setBannerGone(false), 2600);
  };

  return (
    <div className={cx(className, s.phone)} data-flow={flow ?? undefined} ref={ref}>
      <Artwork alt="Latch wallet showing your balance and options to fund, send, receive, and swap tokens" name={PHONE} unoptimized />

      <span aria-hidden="true" className={s.layer}>
        {/* Avatar */}
        <RegionCopy className={cx(s.copy, s.avatar)} name={PHONE} rect={AVATAR} />

        {/* Copy address */}
        <Zone className={cx(s.zone, s.copyZone)} data-on={copied.active || undefined} name={PHONE} onClick={copied.fire} rect={COPY_ZONE}>
          <span className={s.copiedBubble}>Copied</span>
        </Zone>
        <Zone className={cx(s.patch, s.copyCheck)} data-on={copied.active || undefined} name={PHONE} rect={COPY_ICON}>
          <CheckGlyph />
        </Zone>

        {/* Bell */}
        <RegionCopy
          className={cx(s.copy, s.bell, ring.active && s.ringing)}
          key={`bell-${ring.count}`}
          name={PHONE}
          rect={BELL}
        />
        <Zone className={cx(s.zone, s.round)} name={PHONE} onClick={ring.fire} onPointerEnter={(event) => event.pointerType === "mouse" && ring.fire()} rect={BELL}>
          <span className={cx(s.bellDot, ring.active && s.bellDotOn)} />
        </Zone>

        {/* Show / hide balance */}
        <Zone className={cx(s.zone, s.balanceZone)} name={PHONE} onClick={() => setBalanceHidden((value) => !value)} rect={BALANCE_ZONE} />
        <Zone className={cx(s.patch, s.balancePatch)} data-on={balanceHidden || undefined} name={PHONE} rect={BALANCE_PATCH}>
          <span className={s.balanceDots}>
            <span className={s.balanceDollar}>$</span>
            {Array.from({ length: 6 }, (_, index) => <i key={index} style={vars({ "--i": index })} />)}
          </span>
          <span className={s.changeDots}>{Array.from({ length: 4 }, (_, index) => <i key={index} />)}</span>
        </Zone>
        <Zone className={cx(s.patch, s.eyePatch)} data-on={balanceHidden || undefined} name={PHONE} rect={EYE_PATCH}>
          <EyeGlyph />
        </Zone>

        {/* Fund, Send, Receive, Swap */}
        {ACTIONS.map((action, index) => {
          const zone: Rect = { x: action.x - 40, y: 300, w: 80, h: 112 };
          const pressed = actionPulses[index];
          return (
            <Zone
              className={cx(s.zone, s.action)}
              data-on={pressed.active || (index === 1 && autoTap === "send") || undefined}
              key={action.label}
              name={PHONE}
              onClick={index === 1 ? openSend : undefined}
              onPointerDown={pressed.fire}
              rect={zone}
            >
              <RegionCopy className={cx(s.copy, s.actionCircle)} name={PHONE} rect={circle(action.x, ACTION_Y, ACTION_DIAMETER)} within={zone} />
              {pressed.count > 0 && <span className={s.ripple} key={pressed.count} style={placement(PHONE, circle(action.x, ACTION_Y, ACTION_DIAMETER), zone)} />}
            </Zone>
          );
        })}

        {/* Multisig banner: hover lifts it, the close button sends it away and it slides back */}
        <Zone className={s.screenClip} name={PHONE} rect={SCREEN}>
          <Zone className={cx(s.patch, s.bannerPatch)} data-on={bannerGone || undefined} name={PHONE} rect={BANNER_PATCH} within={SCREEN} />
          <RegionCopy className={cx(s.copy, s.banner, bannerGone && s.bannerGone)} name={PHONE} rect={BANNER} within={SCREEN} />
        </Zone>
        <Zone className={cx(s.zone, s.bannerZone)} name={PHONE} rect={{ ...BANNER, w: BANNER.w - 40 }} />
        <Zone className={cx(s.zone, s.round, s.bannerClose)} name={PHONE} onClick={dismissBanner} rect={BANNER_CLOSE} />
      </span>

      <SendFlow
        amount={amount}
        autoTap={autoTap}
        onAmount={setAmount}
        onBack={() => setFlow((step) => (step === "review" ? "amount" : null))}
        onDone={() => setFlow(null)}
        onNext={(step) => {
          setFlow(step);
          if (step === "passkey") setTimeout(() => setFlow((current) => (current === "passkey" ? "sent" : current)), 1500);
        }}
        step={flow}
      />

      {/* Tags that float in front of the phone, whole (they used to be clipped by the card's edges). */}
      <span aria-hidden="true" className={cx(s.ribbon, s.ribbonRight)}>
        <Artwork name="send.svg" />
        Send Token
      </span>
      <span aria-hidden="true" className={cx(s.ribbon, s.ribbonLeft)}>
        <SwapGlyph />
        Swap Token
      </span>
    </div>
  );
}

type FlowStep = "amount" | "review" | "passkey" | "sent";
// The phone's screen below the status bar, in phone.png pixels.
const FLOW_SCREEN: Rect = { x: 22, y: 62, w: 402, h: 468 };
const QUICK_AMOUNTS = ["25", "50", "125", "250"] as const;
const formatAmount = (value: string) => (value ? Number(value).toLocaleString("en-US", { minimumFractionDigits: 2 }) : "0.00");

/**
 * A send, on the phone's own screen: recipient and amount, review, passkey, sent. Illustrative only: nothing leaves the
 * page. `autoTap` marks the control the autoplay is "pressing", so the motion reads like a finger.
 */
function SendFlow({ step, amount, autoTap, onAmount, onNext, onBack, onDone }: {
  step: FlowStep | null;
  amount: string;
  autoTap: string | null;
  onAmount: (value: string) => void;
  onNext: (step: FlowStep) => void;
  onBack: () => void;
  onDone: () => void;
}) {
  const order: FlowStep[] = ["amount", "review", "passkey", "sent"];
  const at = step ? order.indexOf(step) : -1;
  const screen = (name: "amount" | "review" | "sent") => {
    const index = name === "sent" ? 3 : order.indexOf(name);
    const current = name === "review" ? step === "review" || step === "passkey" : step === name;
    return current ? s.flowCurrent : index < at ? s.flowPast : s.flowNext;
  };
  const pressed = (id: string) => (autoTap === id ? s.flowPressed : undefined);

  return (
    <div aria-hidden="true" className={s.flow} data-open={step ? true : undefined} style={placement(PHONE, FLOW_SCREEN)}>
      {/* 1. Who and how much */}
      <section className={cx(s.flowScreen, screen("amount"))}>
        <header className={s.flowHeader}>
          <button className={s.flowBack} onClick={onBack} tabIndex={-1} type="button"><BackGlyph /></button>
          <span>Send</span>
        </header>
        <div className={s.flowCard}>
          <span className={s.flowAvatar}>EJ</span>
          <span className={s.flowWho}>
            <strong>Ella James</strong>
            <small>GAKX…7LQP</small>
          </span>
          <span className={s.flowVerified}><CheckGlyph /></span>
        </div>
        <div className={s.flowToken}>
          <span className={s.flowTokenIcon}>$</span>
          <strong>USDC</strong>
          <small>Balance 1,240.00</small>
        </div>
        <div className={s.flowAmount}>
          <span className={cx(s.flowDigits, !amount && s.flowEmpty)}>${amount || "0"}</span>
          <i className={s.flowCaret} />
        </div>
        <p className={s.flowCaption}>{formatAmount(amount)} USDC · no fee</p>
        <div className={s.flowChips}>
          {QUICK_AMOUNTS.map((value) => (
            <button className={cx(s.flowChip, amount === value && s.flowChipOn)} key={value} onClick={() => onAmount(value)} tabIndex={-1} type="button">
              ${value}
            </button>
          ))}
        </div>
        <button className={cx(s.flowPrimary, pressed("continue"))} disabled={!Number(amount)} onClick={() => onNext("review")} tabIndex={-1} type="button">
          Continue
        </button>
      </section>

      {/* 2. Review, then the passkey sheet */}
      <section className={cx(s.flowScreen, screen("review"))}>
        <header className={s.flowHeader}>
          <button className={s.flowBack} onClick={onBack} tabIndex={-1} type="button"><BackGlyph /></button>
          <span>Review</span>
        </header>
        <p className={s.flowReviewLabel}>You’re sending</p>
        <p className={s.flowReviewAmount}>{formatAmount(amount)} <small>USDC</small></p>
        <dl className={s.flowRows}>
          <div><dt>To</dt><dd>Ella James <small>GAKX…7LQP</small></dd></div>
          <div><dt>Network fee</dt><dd className={s.flowGreen}><CheckGlyph /> Sponsored</dd></div>
          <div><dt>Arrives</dt><dd>Instantly</dd></div>
        </dl>
        <button className={cx(s.flowPrimary, pressed("approve"))} onClick={() => onNext("passkey")} tabIndex={-1} type="button">
          <FaceIdGlyph /> Approve with passkey
        </button>
        <div className={s.flowSheet} data-open={step === "passkey" || undefined}>
          <span className={s.flowScan}>
            <svg viewBox="0 0 48 48"><circle cx="24" cy="24" pathLength="1" r="22" /></svg>
            <FaceIdGlyph />
          </span>
          <strong>Confirm with Face ID</strong>
          <small>Your passkey approves this send</small>
        </div>
      </section>

      {/* 3. Sent */}
      <section className={cx(s.flowScreen, s.flowSent, screen("sent"))}>
        <span className={s.flowBurst}>
          <svg fill="none" viewBox="0 0 24 24"><path d="m6 12.5 4 4 8-9" pathLength="1" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.6" /></svg>
          {Array.from({ length: 8 }, (_, index) => <i key={index} style={vars({ "--a": `${index * 45}deg` })} />)}
        </span>
        <strong className={s.flowSentTitle}>Sent!</strong>
        <p className={s.flowSentDetail}>{formatAmount(amount)} USDC to Ella James</p>
        <p className={s.flowSentNote}>Approved with your passkey · fee sponsored</p>
        <button className={cx(s.flowPrimary, pressed("done"))} onClick={onDone} tabIndex={-1} type="button">Done</button>
      </section>
    </div>
  );
}

function BackGlyph() {
  return (
    <svg fill="none" viewBox="0 0 24 24">
      <path d="M15 5 8 12l7 7" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" />
    </svg>
  );
}

function SwapGlyph() {
  return (
    <svg fill="none" viewBox="0 0 24 24">
      <path d="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" />
    </svg>
  );
}

function CheckGlyph() {
  return (
    <svg fill="none" viewBox="0 0 20 20">
      <path d="m4.5 10.5 3.5 3.5 7.5-8" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.4" />
    </svg>
  );
}

function EyeGlyph() {
  return (
    <svg fill="none" viewBox="0 0 20 20">
      <path d="M1.8 10S4.8 4.5 10 4.5 18.2 10 18.2 10 15.2 15.5 10 15.5 1.8 10 1.8 10Z" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="10" cy="10" r="2.6" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* The Smart Account card: tilts towards the pointer, with a glare and avatars on a deeper layer                      */
/* ------------------------------------------------------------------------------------------------------------------ */

// Illustrative Stellar contract address; no live account is connected to this card.
const SMART_ACCOUNT_ADDRESS = "CCOPIKM2AEHPST5LLJVQVZHHMVRDWDHLJCMLNOQGXZGEVHX5S64JUTTU";
const SHORT_SMART_ACCOUNT_ADDRESS = `${SMART_ACCOUNT_ADDRESS.slice(0, 6)}...${SMART_ACCOUNT_ADDRESS.slice(-4)}`;
const AVATARS: Rect[] = [
  { x: 109, y: 24, w: 110, h: 110 },
  { x: 21, y: 39, w: 53, h: 53 },
  { x: 109, y: 149, w: 72, h: 64 },
];

function CopyGlyph() {
  return (
    <svg aria-hidden="true" fill="none" viewBox="0 0 16 18">
      <rect height="12" rx="2" stroke="currentColor" strokeWidth="1.4" width="9" x="6" y="1" />
      <path d="M3 5H2a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1v-1" stroke="currentColor" strokeLinecap="round" strokeWidth="1.4" />
    </svg>
  );
}

export function SmartAccountIllustration({ className }: { className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const frame = useRef(0);
  const [tracking, setTracking] = useState(false);
  const shine = usePulse(900);
  const badgeCopied = usePulse(1400);
  const rowCopied = usePulse(1400);
  const intro = useTouchIntro<HTMLDivElement>(() => shine.fire());

  // The whole card (its <article>) steers the tilt: mouse movement, or a finger dragged across it on touch screens.
  useEffect(() => {
    const node = ref.current;
    const area = node?.closest("article");
    if (!node || !area) return;
    area.style.touchAction = "pan-y";

    const move = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" && event.buttons === 0) return;
      const box = node.getBoundingClientRect();
      const x = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
      const y = Math.min(1, Math.max(0, (event.clientY - box.top) / box.height));
      cancelAnimationFrame(frame.current);
      frame.current = requestAnimationFrame(() => {
        node.style.setProperty("--px", (x * 2 - 1).toFixed(3));
        node.style.setProperty("--py", (y * 2 - 1).toFixed(3));
        node.style.setProperty("--gx", `${(x * 100).toFixed(1)}%`);
        node.style.setProperty("--gy", `${(y * 100).toFixed(1)}%`);
      });
      setTracking(true);
    };
    const release = () => {
      cancelAnimationFrame(frame.current);
      node.style.setProperty("--px", "0");
      node.style.setProperty("--py", "0");
      setTracking(false);
    };
    const lift = (event: PointerEvent) => event.pointerType !== "mouse" && release();

    area.addEventListener("pointermove", move);
    area.addEventListener("pointerdown", move);
    area.addEventListener("pointerleave", release);
    area.addEventListener("pointercancel", release);
    area.addEventListener("pointerup", lift);
    return () => {
      cancelAnimationFrame(frame.current);
      area.removeEventListener("pointermove", move);
      area.removeEventListener("pointerdown", move);
      area.removeEventListener("pointerleave", release);
      area.removeEventListener("pointercancel", release);
      area.removeEventListener("pointerup", lift);
    };
  }, []);

  return (
    <div className={className} ref={intro}>
      <div
        className={cx(s.tiltStage, tracking && s.tracking)}
        onClick={(event) => !(event.target as HTMLElement).closest("button") && shine.fire()}
        ref={ref}
      >
        <div aria-label="A Latch Smart Account with a Stellar contract address and multiple signers" className={cx(page.smartCardArt, s.tiltCard)} role="img">
          <Artwork name="wallet-card.png" />
          <span aria-hidden="true" className={cx(s.glare, tracking && s.glareOn)} />
          <span aria-hidden="true" className={cx(s.shine, shine.active && s.shineOn)} key={`shine-${shine.count}`} />
          <button
            aria-hidden="true"
            className={cx(page.smartCardAddressBadge, s.badge)}
            data-on={badgeCopied.active || undefined}
            onClick={badgeCopied.fire}
            tabIndex={-1}
            type="button"
          >
            <span>{badgeCopied.active ? "Copied!" : SHORT_SMART_ACCOUNT_ADDRESS}</span>
            {badgeCopied.active ? <span className={s.badgeCheck}><CheckGlyph /></span> : <CopyGlyph />}
          </button>
          <span aria-hidden="true" className={cx(page.smartCardAddressRow, s.addressRow)}>
            <span>{SHORT_SMART_ACCOUNT_ADDRESS}</span>
            <button className={cx(page.smartCardCopyLabel, s.copyButton)} data-on={rowCopied.active || undefined} onClick={rowCopied.fire} tabIndex={-1} type="button">
              {rowCopied.active ? <>Copied <span className={s.badgeCheck}><CheckGlyph /></span></> : <>Copy <CopyGlyph /></>}
            </button>
          </span>
        </div>
        <div className={cx(page.smartCardPeople, s.people)}>
          <Artwork name="wallet-people.png" unoptimized />
          {AVATARS.map((rect, index) => (
            <RegionCopy className={cx(s.copy, s.avatarCopy)} key={`${rect.x}-${rect.y}`} name="wallet-people.png" rect={rect} style={vars({ "--depth": index + 1 })} />
          ))}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* "Skip the secret words": a closed wallet that opens and lets the coins out                                          */
/* ------------------------------------------------------------------------------------------------------------------ */

// The coins are cut straight out of the original artwork (public/demo-assets/wallet-coins.png, at 2x) and placed at their
// original spots in the card's 389 x 333 space. The yellow coin is tucked into the wallet in that artwork, so its hidden
// lower part was never drawn: it rises straight up from behind the flap, which keeps that edge out of sight.
type Coin = { name: string; x: number; y: number; w: number; h: number; delay: number; float: number; rise?: boolean };
const COINS: Coin[] = [
  { name: "coin-usdc.png", x: 97.6, y: 133.9, w: 68.9, h: 90.6, delay: 0, float: 3.4 },
  { name: "coin-violet.png", x: 152.6, y: 72.6, w: 89.8, h: 70.5, delay: 70, float: 4.1 },
  { name: "coin-usdt.png", x: 213.9, y: 122.9, w: 100.1, h: 50.3, delay: 140, float: 3.7 },
  { name: "coin-xlm.png", x: 193, y: 181.1, w: 97.4, h: 125.1, delay: 210, float: 4.5, rise: true },
];
const MOUTH = { x: 262, y: 298 };
const SPARKLES = [
  { x: 86, y: 118, size: 11, delay: 260 },
  { x: 318, y: 96, size: 9, delay: 340 },
  { x: 176, y: 58, size: 8, delay: 420 },
  { x: 340, y: 196, size: 12, delay: 300 },
];

export function SecretWordsArt() {
  const [ref, open] = useScene<HTMLDivElement>({ scope: "article" });

  return (
    <div aria-hidden="true" className={cx(page.featureArt, s.secretArt)} data-open={open || undefined} ref={ref}>
      <svg className={s.secretSvg} viewBox="0 0 389 333">
        <g className={s.walletBack}>
          <image height="125.5" href="/landing-assets/wallet-back.png" width="142.5" x="179.9" y="225.8" />
          {/* A lid over the panel while the wallet is closed; it fades away as the wallet opens. */}
          <g className={s.walletLid}>
            <path d="M196 230q4-7 14-7l112-1q11 0 9 11l-32 118H190Z" fill="#000" />
            <path d="M190 240q2-13 14-13l114-1q9 0 7 9l-32 116H190Z" fill="#8bb101" />
          </g>
        </g>

        {COINS.map((coin) => (
          <g
            className={s.coin}
            key={coin.name}
            style={vars(
              coin.rise
                ? { "--in-x": "0px", "--in-y": "92px", "--spin": "0deg", "--in-scale": 1, "--delay": `${coin.delay}ms` }
                : { "--in-x": `${MOUTH.x - (coin.x + coin.w / 2)}px`, "--in-y": `${MOUTH.y - (coin.y + coin.h / 2)}px`, "--spin": `${coin.x < 150 ? -70 : 70}deg`, "--in-scale": 0.26, "--delay": `${coin.delay}ms` },
            )}
          >
            <g className={s.coinFloat} style={vars({ "--float": `${coin.float}s` })}>
              <image height={coin.h} href={`/landing-assets/${coin.name}`} width={coin.w} x={coin.x} y={coin.y} />
            </g>
          </g>
        ))}

        <g>
          <image height="110.8" href="/landing-assets/wallet-flap.png" width="210.2" x="63.55" y="240.4" />
          <g className={s.strap}>
            <path d="M140 236h36v24a7 7 0 0 1-7 7h-22a7 7 0 0 1-7-7Z" fill="#a9d11f" stroke="#000" strokeWidth="3" />
            <circle cx="158" cy="255" fill="#8bb101" r="4.5" stroke="#000" strokeWidth="2.5" />
          </g>
        </g>

        {SPARKLES.map((sparkle) => (
          <path
            className={s.sparkle}
            d={`M${sparkle.x} ${sparkle.y - sparkle.size}Q${sparkle.x + 1.5} ${sparkle.y - 1.5} ${sparkle.x + sparkle.size} ${sparkle.y}Q${sparkle.x + 1.5} ${sparkle.y + 1.5} ${sparkle.x} ${sparkle.y + sparkle.size}Q${sparkle.x - 1.5} ${sparkle.y + 1.5} ${sparkle.x - sparkle.size} ${sparkle.y}Q${sparkle.x - 1.5} ${sparkle.y - 1.5} ${sparkle.x} ${sparkle.y - sparkle.size}Z`}
            fill="#ffc508"
            key={`${sparkle.x}-${sparkle.y}`}
            style={vars({ "--delay": `${sparkle.delay}ms` })}
          />
        ))}

      </svg>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* "Make yourself at home": working Face ID / fingerprint switches over floating tiles                                 */
/* ------------------------------------------------------------------------------------------------------------------ */

function FaceIdGlyph() {
  return (
    <svg fill="none" viewBox="0 0 24 24">
      <path d="M3 8V5.5A2.5 2.5 0 0 1 5.5 3H8M16 3h2.5A2.5 2.5 0 0 1 21 5.5V8M21 16v2.5a2.5 2.5 0 0 1-2.5 2.5H16M8 21H5.5A2.5 2.5 0 0 1 3 18.5V16" stroke="currentColor" strokeLinecap="round" strokeWidth="1.7" />
      <path d="M9 9v1.5M15 9v1.5M12 9v4h-1M9.2 16a4.6 4.6 0 0 0 5.6 0" stroke="currentColor" strokeLinecap="round" strokeWidth="1.7" />
    </svg>
  );
}

function FingerprintPaths() {
  return (
    <g stroke="currentColor" strokeLinecap="round" strokeWidth="1.6">
      <path d="M5.2 7.6A8 8 0 0 1 19.6 9" pathLength="1" />
      <path d="M4 12.4a8.2 8.2 0 0 1 .6-3M20 12.2v1.3" pathLength="1" />
      <path d="M7.4 19.4A8.6 8.6 0 0 1 6.6 12a5.4 5.4 0 0 1 10.8 0v1.6" pathLength="1" />
      <path d="M10.4 20.8A11 11 0 0 1 9.4 12a2.6 2.6 0 0 1 5.2 0c0 3 .5 5.4 1.6 7.6" pathLength="1" />
      <path d="M12 12c0 3.4.7 6.4 2 8.8" pathLength="1" />
    </g>
  );
}

function FingerprintGlyph() {
  return (
    <svg fill="none" viewBox="0 0 24 24">
      <FingerprintPaths />
    </svg>
  );
}

function LockTile({ unlocked }: { unlocked: boolean }) {
  return (
    <svg viewBox="0 0 120 120">
      <rect fill="#ffeb35" height="96" rx="22" width="96" x="10" y="18" />
      <rect fill="#ecd109" height="96" rx="22" width="96" x="16" y="10" />
      <rect fill="url(#lock-tile-light)" height="96" opacity=".6" rx="22" width="96" x="16" y="10" />
      <g className={cx(s.shackle, unlocked && s.shackleOpen)}>
        <path d="M52 56v-9a12 12 0 0 1 24 0v9" fill="none" stroke="#fff" strokeLinecap="round" strokeWidth="5" />
      </g>
      <rect fill="none" height="26" rx="6" stroke="#fff" strokeWidth="5" width="36" x="46" y="55" />
      <circle cx="64" cy="67" fill="#fff" r="3.4" />
      <defs>
        <linearGradient id="lock-tile-light" x1="0" x2="1" y1="0" y2="1">
          <stop stopColor="#fff36b" />
          <stop offset="1" stopColor="#ecd109" stopOpacity="0" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function SolidTile({ face, edge, children }: { face: string; edge: string; children?: ReactNode }) {
  return (
    <svg viewBox="0 0 120 120">
      <rect fill={edge} height="96" rx="22" width="96" x="10" y="18" />
      <rect fill={face} height="96" rx="22" width="96" x="16" y="10" />
      {children}
    </svg>
  );
}

const PASSKEY_OPTIONS = [
  { id: "face", title: "Face ID", detail: "Use Face ID authentication", glyph: <FaceIdGlyph /> },
  { id: "fingerprint", title: "Fingerprint", detail: "Use your fingerprint", glyph: <FingerprintGlyph /> },
] as const;

export function PasskeyHomeArt() {
  const ref = useRef<HTMLDivElement>(null);
  const [enabled, setEnabled] = useState<Record<string, boolean>>({ face: true, fingerprint: false });
  const [justSwitched, setJustSwitched] = useState<string | null>(null);
  const [lockShake, setLockShake] = useState(0);
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const unlocked = enabled.face || enabled.fingerprint;
  const toggle = (id: string) => {
    const next = { ...enabled, [id]: !enabled[id] };
    setEnabled(next);
    if (!next.face && !next.fingerprint) setLockShake((count) => count + 1);
    setJustSwitched(id);
  };

  // Touch screens: switch the fingerprint on by itself the first time the card is on screen, as a hint.
  const intro = useTouchIntro<HTMLDivElement>(() => setTimeout(() => toggle("fingerprint"), 700));

  const drift = (event: ReactPointerEvent) => {
    if (event.pointerType !== "mouse" || !ref.current) return;
    const box = ref.current.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width - 0.5;
    const y = (event.clientY - box.top) / box.height - 0.5;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      ref.current?.style.setProperty("--px", x.toFixed(3));
      ref.current?.style.setProperty("--py", y.toFixed(3));
    });
  };
  const settle = () => {
    cancelAnimationFrame(frame.current);
    ref.current?.style.setProperty("--px", "0");
    ref.current?.style.setProperty("--py", "0");
  };

  return (
    <div className={cx(page.featureArt, s.passkeyArt)} onPointerLeave={settle} onPointerMove={drift} ref={ref}>
      <div className={s.passkeyInner} ref={intro}>
        <span aria-hidden="true" className={cx(s.tile, s.tileLock)}>
          <span className={s.tileFloat} key={`lock-${lockShake}`}>
            <span className={cx(s.tileTurn, lockShake > 0 && s.tileShake)}>
              <LockTile unlocked={unlocked} />
            </span>
          </span>
        </span>
        <span aria-hidden="true" className={cx(s.tile, s.tilePrint, enabled.fingerprint && s.tileGlow)}>
          <span className={s.tileFloat}>
            <span className={s.tileTurn}>
              <SolidTile edge="#c79bff" face="#9e4aff">
                <g color="#fff" fill="none" transform="translate(34 28) scale(2.5)">
                  <FingerprintPaths />
                </g>
              </SolidTile>
            </span>
          </span>
        </span>
        <span aria-hidden="true" className={cx(s.tile, s.tileLime)}>
          <span className={s.tileFloat}>
            <span className={s.tileTurn}>
              <SolidTile edge="#c6e86f" face="#a1c952" />
            </span>
          </span>
        </span>

        <div aria-label="Example passkey settings" className={s.glassCard} role="group">
          {PASSKEY_OPTIONS.map((option) => {
            const on = enabled[option.id];
            return (
              <div className={s.passkeyRow} data-on={on || undefined} key={option.id}>
                <span aria-hidden="true" className={cx(s.passkeyIcon, s[`icon-${option.id}`], on && justSwitched === option.id && s.iconPlay)} key={`${option.id}-${on}`}>
                  {option.glyph}
                  {option.id === "face" && <i className={s.scanLine} />}
                </span>
                <span className={s.passkeyText}>
                  <span className={s.passkeyTitle}>{option.title}</span>
                  <span className={s.passkeyDetail}>{option.detail}</span>
                </span>
                <button
                  aria-checked={on}
                  aria-label={`${option.title} (example)`}
                  className={s.switch}
                  onClick={() => toggle(option.id)}
                  role="switch"
                  type="button"
                >
                  <span className={s.switchKnob} />
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* "Approve with a passkey": the original artwork in layers; Approve runs the passkey flow, Cancel shakes its head     */
/* ------------------------------------------------------------------------------------------------------------------ */

type ApprovalStep = "idle" | "verifying" | "approved" | "sent";
// Button boxes in the artwork's 389 x 333 space.
const APPROVE_BUTTON: Rect = { x: 238, y: 257, w: 110, h: 29 };
const CANCEL_BUTTON: Rect = { x: 136, y: 257, w: 94, h: 29 };
const SHIELD_TILE: Rect = { x: 136, y: 141, w: 38, h: 38 };
const SENT_BADGE: Rect = { x: 236, y: 70, w: 66, h: 26 };
const APPROVAL: ArtworkName = "approval-review.svg";

export function ApprovalArt() {
  const [ref, active] = useScene<HTMLDivElement>({ scope: "article" });
  const [step, setStep] = useState<ApprovalStep>("idle");
  const [shake, setShake] = useState(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const approve = () => {
    if (step !== "idle") return;
    timers.current.forEach(clearTimeout);
    setStep("verifying");
    timers.current = [
      setTimeout(() => setStep("approved"), 900),
      setTimeout(() => setStep("sent"), 1600),
      setTimeout(() => setStep("idle"), 4200),
    ];
  };

  // Touch screens: run the flow once by itself the first time the card is on screen.
  const intro = useTouchIntro<HTMLDivElement>(() => setTimeout(approve, 700));

  return (
    <div className={cx(page.featureArt, s.approvalArt)} data-active={active || undefined} data-step={step} ref={ref}>
      <div className={s.approvalInner} ref={intro}>
        <div className={s.reviewLayer}>
          <Artwork alt="A Latch transaction review with a passkey approval prompt" name={APPROVAL} />
          <span aria-hidden="true" className={s.sentBadge} style={placement(APPROVAL, SENT_BADGE)}>
            <CheckGlyph /> Sent
          </span>
        </div>

        <div className={s.promptLayer} key={`prompt-${shake}`}>
          <div className={cx(s.promptMotion, shake > 0 && s.promptShake)}>
            <Artwork name="approval-prompt.svg" />
            <span aria-hidden="true" className={s.shieldRing} style={placement(APPROVAL, SHIELD_TILE)} />
            <span aria-hidden="true" className={s.layerImage}><Artwork className={s.shieldLayer} name="approval-shield.svg" /></span>
            <span aria-hidden="true" className={s.layerImage}><Artwork className={s.fingerprintLayer} name="approval-fingerprint.svg" /></span>
            <span aria-hidden="true" className={s.layerImage}><Artwork className={s.approveLayer} name="approval-approve.svg" /></span>
            <button
              aria-label="Approve (example)"
              className={s.approveButton}
              onClick={approve}
              style={placement(APPROVAL, APPROVE_BUTTON)}
              type="button"
            >
              <span aria-hidden="true" className={s.approveState}>
                {step === "verifying" && <span className={s.spinner} />}
                {(step === "approved" || step === "sent") && <><CheckGlyph /> Approved</>}
              </span>
            </button>
            <button
              aria-label="Cancel (example)"
              className={s.cancelButton}
              onClick={() => step === "idle" && setShake((count) => count + 1)}
              style={placement(APPROVAL, CANCEL_BUTTON)}
              type="button"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
