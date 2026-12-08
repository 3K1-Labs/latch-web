/**
 * Request handlers for app/api/demo/*. Dependencies are injected so tests can
 * run without a database or the network; the route files wire in the real ones.
 *
 * Every response is JSON. Errors carry a `code` the browser maps to its copy:
 * network_unavailable (503, a read failed: unknown, not "empty"),
 * spending_limit_exceeded (422, the rule said no; nothing was submitted),
 * rejected (422), rule_missing (409), expired (400), wrong_host (400),
 * not_found (404), forbidden (403), bad_request (400), failed (500/502).
 */
import { createHash } from "node:crypto";
import { StrKey } from "@stellar/stellar-sdk";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { ERROR_SPENDING_LIMIT_EXCEEDED } from "../constants";
import { b64uDecode, derToCompactLowS, encodeWebAuthnSigData } from "../webauthn-codec";
import type * as chainModule from "./chain";
import { ChainReadError, ChainRejectedError, RuleMissingError, type SignerScheme } from "./chain";
import { DemoConfigError, readDemoServerConfig, requestOrigin, resolveRelyingParty, WALLET_RP_ID, type DemoServerConfig } from "./config";
import type * as passkeysModule from "./passkeys";
import { clientAddress, createRateLimiter } from "./rate-limit";
import { encodeMlDsaSigData, MLDSA65_PUBLIC_KEY_BYTES, MLDSA65_SIGNATURE_BYTES } from "./soroban-tx";
import type { DemoPasskeyStore } from "./store";
import { signToken, TokenError, verifyToken } from "./token";

export interface DemoHandlerDeps {
  config: () => DemoServerConfig;
  store: DemoPasskeyStore;
  chain: Pick<typeof chainModule, "predictAccountAddress" | "deployAccount" | "isDeployed" | "readAccountState" | "readBalance" | "prepareSend" | "prepareInstallLimit" | "submitSigned">;
  passkeys: Pick<typeof passkeysModule, "registrationOptions" | "verifyRegistration" | "authenticationOptions" | "verifyAuthentication">;
  log?: (message: string, error: unknown) => void;
  /** Clock for the rate limits (tests). */
  now?: () => number;
}

const MAX_BODY_BYTES = 16 * 1024;
const PREPARED_TTL_MS = 4 * 60 * 1000;
const KEY_DATA_HEX = /^04[0-9a-f]{128}[0-9a-f]{2,1024}$/i;
/** ML-DSA key data: sha256(public key). */
const MLDSA_KEY_DATA_HEX = /^[0-9a-f]{64}$/i;
const MAX_AMOUNT_STROOPS = BigInt("1000000000000000");
const PQ_DEPLOY_WINDOW_MS = 10 * 60 * 1000;
const PQ_DEPLOYS_PER_CLIENT = 3;
const PQ_DEPLOYS_PER_INSTANCE = 20;

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body, (_key, value) => (typeof value === "bigint" ? value.toString() : value)), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw new HttpError(413, "bad_request", "Request too large");
  try {
    const value = JSON.parse(text || "{}");
    if (typeof value !== "object" || value === null) throw new Error();
    return value as Record<string, unknown>;
  } catch {
    throw new HttpError(400, "bad_request", "Invalid JSON");
  }
}

/** Only the demo page itself may call the write routes (they spend the bundler's XLM). */
function assertSameOrigin(request: Request, expectedOrigin: string) {
  const origin = request.headers.get("origin");
  if (origin !== null && origin !== expectedOrigin) throw new HttpError(403, "forbidden", "Cross-origin request");
}

function contractAddress(value: unknown): string {
  if (typeof value !== "string" || !StrKey.isValidContract(value)) throw new HttpError(400, "bad_request", "Invalid account address");
  return value;
}

function anyAddress(value: unknown): string {
  if (typeof value !== "string" || !(StrKey.isValidEd25519PublicKey(value) || StrKey.isValidContract(value))) {
    throw new HttpError(400, "bad_request", "Invalid Stellar address");
  }
  return value;
}

/** "passkey" when absent, so the passkey flow's requests are unchanged. */
function signerScheme(value: unknown): SignerScheme {
  if (value === undefined || value === null || value === "passkey") return "passkey";
  if (value === "mldsa") return "mldsa";
  throw new HttpError(400, "bad_request", "Unknown signer scheme");
}

function keyDataHex(value: unknown, scheme: SignerScheme = "passkey"): string {
  const pattern = scheme === "mldsa" ? MLDSA_KEY_DATA_HEX : KEY_DATA_HEX;
  if (typeof value !== "string" || !pattern.test(value)) throw new HttpError(400, "bad_request", "Invalid key data");
  return value.toLowerCase();
}

/** The origin write routes accept: the passkey relying party's, or (no passkeys involved) the page's own. */
function expectedOrigin(request: Request, config: DemoServerConfig, scheme: SignerScheme): string {
  return scheme === "mldsa" ? requestOrigin(request, config) : resolveRelyingParty(request, config).origin;
}

function amount(value: unknown): bigint {
  if (typeof value !== "string" || !/^\d{1,16}$/.test(value)) throw new HttpError(400, "bad_request", "Invalid amount");
  const stroops = BigInt(value);
  if (stroops <= BigInt(0) || stroops > MAX_AMOUNT_STROOPS) throw new HttpError(400, "bad_request", "Invalid amount");
  return stroops;
}

function b64u(value: unknown, name: string, maxChars = 4096): Uint8Array {
  if (typeof value !== "string" || value.length > maxChars || !/^[A-Za-z0-9_-]+$/.test(value)) throw new HttpError(400, "bad_request", `Invalid ${name}`);
  return b64uDecode(value);
}

/** sig_data from { publicKey, signature } (base64url), after checking the key is the account's signer. */
function mldsaSigData(value: unknown, keyData: string): Uint8Array {
  const body = (value ?? {}) as Record<string, unknown>;
  const publicKey = b64u(body.publicKey, "publicKey", 2700);
  const signature = b64u(body.signature, "signature", 4500);
  if (publicKey.length !== MLDSA65_PUBLIC_KEY_BYTES || signature.length !== MLDSA65_SIGNATURE_BYTES) {
    throw new HttpError(400, "bad_request", "Invalid ML-DSA-65 signature");
  }
  if (createHash("sha256").update(publicKey).digest("hex") !== keyData) throw new HttpError(400, "bad_request", "This key isn't the account's signer");
  return encodeMlDsaSigData(publicKey, signature);
}

export function createDemoHandlers(deps: DemoHandlerDeps) {
  // pq/account has no passkey ceremony and the bundler pays every deploy, so it is the cheapest route to spam.
  // These limits back up the platform rate limit (see README); they are per server instance.
  const pqPerClient = createRateLimiter({ limit: PQ_DEPLOYS_PER_CLIENT, windowMs: PQ_DEPLOY_WINDOW_MS, now: deps.now });
  const pqPerInstance = createRateLimiter({ limit: PQ_DEPLOYS_PER_INSTANCE, windowMs: PQ_DEPLOY_WINDOW_MS, now: deps.now });
  const log = deps.log ?? ((message, error) => console.error(`[demo] ${message}`, error));

  /** Runs a handler and turns every known failure into its JSON error. */
  function handle(name: string, fn: (request: Request, config: DemoServerConfig) => Promise<Response>) {
    return async (request: Request): Promise<Response> => {
      try {
        return await fn(request, deps.config());
      } catch (error) {
        if (error instanceof HttpError) return json(error.status, { code: error.code, message: error.message, ...error.extra });
        if (error instanceof DemoConfigError) {
          const wrongHost = error.message.includes(WALLET_RP_ID);
          if (!wrongHost) log(`${name}: not configured`, error);
          return json(wrongHost ? 400 : 503, { code: wrongHost ? "wrong_host" : "not_configured", message: error.message });
        }
        if (error instanceof TokenError) return json(400, { code: "expired", message: "This request expired. Try again." });
        if (error instanceof RuleMissingError) return json(409, { code: "rule_missing", message: error.message });
        if (error instanceof ChainRejectedError) {
          const code = error.contractErrorCode === ERROR_SPENDING_LIMIT_EXCEEDED ? "spending_limit_exceeded" : "rejected";
          return json(422, { code, contractErrorCode: error.contractErrorCode, message: error.message.slice(0, 500) });
        }
        if (error instanceof ChainReadError) return json(503, { code: "network_unavailable", message: "Stellar testnet couldn't be reached." });
        log(`${name} failed`, error);
        return json(500, { code: "failed", message: "Something went wrong." });
      }
    };
  }

  return {
    registerOptions: handle("register/options", async (request, config) => {
      const rp = resolveRelyingParty(request, config);
      assertSameOrigin(request, rp.origin);
      const body = await readJson(request);
      const displayName = typeof body.displayName === "string" && body.displayName.trim() ? body.displayName.trim().slice(0, 64) : "Latch demo";
      return json(200, await deps.passkeys.registrationOptions(rp, displayName, config.bundlerSecret));
    }),

    /** Verify the new passkey, record it, then deploy its smart account (bundler pays). */
    registerVerify: handle("register/verify", async (request, config) => {
      assertSameOrigin(request, resolveRelyingParty(request, config).origin);
      const body = await readJson(request);
      let passkey;
      try {
        passkey = await deps.passkeys.verifyRegistration(body.token, body.response as RegistrationResponseJSON, config.bundlerSecret);
      } catch (error) {
        if (error instanceof TokenError) throw error;
        throw new HttpError(400, "bad_request", "The passkey couldn't be verified.");
      }
      const address = await deps.chain.predictAccountAddress(config, passkey.keyDataHex);
      // Recorded before deploying: if deploying fails, signing in later still finds (and redeploys) it.
      await deps.store.save({ ...passkey, accountAddress: address });
      try {
        await deps.chain.deployAccount(config, passkey.keyDataHex);
      } catch (error) {
        log("account deploy failed", error);
        throw new HttpError(502, "account_deploy_failed", "The account couldn't be created on Stellar testnet.");
      }
      return json(200, { address, credentialId: passkey.credentialId, keyDataHex: passkey.keyDataHex });
    }),

    signinOptions: handle("signin/options", async (request, config) => {
      const rp = resolveRelyingParty(request, config);
      assertSameOrigin(request, rp.origin);
      return json(200, await deps.passkeys.authenticationOptions(rp, config.bundlerSecret));
    }),

    signinVerify: handle("signin/verify", async (request, config) => {
      assertSameOrigin(request, resolveRelyingParty(request, config).origin);
      const body = await readJson(request);
      const response = body.response as AuthenticationResponseJSON | undefined;
      if (!response || typeof response.id !== "string") throw new HttpError(400, "bad_request", "Missing passkey response");
      const stored = await deps.store.find(response.id);
      if (!stored) throw new HttpError(404, "not_found", "No demo account for this passkey.");
      let counter: number;
      try {
        counter = await deps.passkeys.verifyAuthentication(body.token, response, stored, config.bundlerSecret);
      } catch (error) {
        if (error instanceof TokenError) throw error;
        throw new HttpError(400, "bad_request", "The passkey couldn't be verified.");
      }
      await deps.store.updateSignCount(stored.credentialId, counter);
      if (!(await deps.chain.isDeployed(config, stored.accountAddress))) {
        // Recorded but never deployed (deploy failed at create): finish it now.
        await deps.chain.deployAccount(config, stored.keyDataHex);
      }
      return json(200, { address: stored.accountAddress, credentialId: stored.credentialId, keyDataHex: stored.keyDataHex });
    }),

    /**
     * POST { keyDataHex }: deploy a post-quantum account (one ML-DSA-65
     * signer, key data sha256(public key)) through the demo factory, bundler
     * paying. Idempotent: the same key always gets the same account. No
     * record is kept: the browser holds the key, and the address follows
     * from it.
     */
    pqAccount: handle("pq/account", async (request, config) => {
      assertSameOrigin(request, requestOrigin(request, config));
      const body = await readJson(request);
      const key = keyDataHex(body.keyDataHex, "mldsa");
      // Client first, so a refused client doesn't use up the instance's allowance.
      let limited = pqPerClient.take(clientAddress(request));
      if (limited.ok) limited = pqPerInstance.take("all");
      if (!limited.ok) {
        throw new HttpError(429, "rate_limited", "Too many accounts were created from here. Try again in a few minutes.", { retryAfterSeconds: limited.retryAfterSeconds });
      }
      let address: string;
      try {
        address = await deps.chain.deployAccount(config, key, "mldsa");
      } catch (error) {
        if (error instanceof ChainReadError) throw error;
        log("pq account deploy failed", error);
        throw new HttpError(502, "account_deploy_failed", "The account couldn't be created on Stellar testnet.");
      }
      return json(200, { address, keyDataHex: key });
    }),

    /** GET ?address=C…&keyDataHex=…[&scheme=mldsa]: deployed, balance, spending limit and usage. */
    account: handle("account", async (request, config) => {
      const params = new URL(request.url).searchParams;
      const address = contractAddress(params.get("address"));
      const scheme = signerScheme(params.get("scheme"));
      const key = params.get("keyDataHex") ? keyDataHex(params.get("keyDataHex"), scheme) : null;
      const state = await deps.chain.readAccountState(config, address, key, scheme);
      return json(200, state);
    }),

    /** GET ?address=G…|C…: native XLM balance. */
    balance: handle("balance", async (request, config) => {
      const address = anyAddress(new URL(request.url).searchParams.get("address"));
      return json(200, { balanceStroops: await deps.chain.readBalance(config, address) });
    }),

    /**
     * POST { action: "send", address, keyDataHex, to, amountStroops } or
     * { action: "install-limit", address, keyDataHex }: builds the
     * transaction and returns the digest the passkey signs, plus a token
     * that only /submit accepts. install-limit answers { installed: true }
     * when the limit is already there.
     */
    prepare: handle("prepare", async (request, config) => {
      const body = await readJson(request);
      const scheme = signerScheme(body.scheme);
      assertSameOrigin(request, expectedOrigin(request, config, scheme));
      const address = contractAddress(body.address);
      const key = keyDataHex(body.keyDataHex, scheme);
      let prepared;
      if (body.action === "send") {
        const to = anyAddress(body.to);
        if (to === address) throw new HttpError(400, "bad_request", "Choose a different recipient");
        prepared = await deps.chain.prepareSend(config, address, key, to, amount(body.amountStroops), scheme);
      } else if (body.action === "install-limit") {
        prepared = await deps.chain.prepareInstallLimit(config, address, key, scheme);
        if (!prepared) return json(200, { installed: true });
      } else {
        throw new HttpError(400, "bad_request", "Unknown action");
      }
      const token = signToken({ purpose: "tx", action: body.action, address, keyDataHex: key, scheme, prepared }, config.bundlerSecret, PREPARED_TTL_MS);
      return json(200, { token, authDigestHex: prepared.authDigestHex });
    }),

    /**
     * POST { token, assertion: { authenticatorData, clientDataJSON, signature } }
     * (passkey) or { token, mldsa: { publicKey, signature } } (post-quantum),
     * base64url: attaches the signature, checks it against the account's
     * rules, and submits with the bundler paying. Over the limit: 422
     * spending_limit_exceeded, and nothing is submitted.
     */
    submit: handle("submit", async (request, config) => {
      const body = await readJson(request);
      const token = verifyToken<{ purpose: "tx"; keyDataHex: string; scheme?: SignerScheme; prepared: chainModule.PreparedTx }>(body.token, config.bundlerSecret, "tx");
      const scheme = token.scheme ?? "passkey";
      assertSameOrigin(request, expectedOrigin(request, config, scheme));
      if (scheme === "mldsa") {
        const result = await deps.chain.submitSigned(config, token.prepared, token.keyDataHex, mldsaSigData(body.mldsa, token.keyDataHex), "mldsa");
        return json(200, result);
      }
      const assertion = (body.assertion ?? {}) as Record<string, unknown>;
      let sigData: Uint8Array;
      try {
        sigData = encodeWebAuthnSigData({
          authenticatorData: b64u(assertion.authenticatorData, "authenticatorData"),
          clientDataJSON: b64u(assertion.clientDataJSON, "clientDataJSON"),
          signature: derToCompactLowS(b64u(assertion.signature, "signature")),
        });
      } catch (error) {
        if (error instanceof HttpError) throw error;
        throw new HttpError(400, "bad_request", "Invalid passkey signature");
      }
      const result = await deps.chain.submitSigned(config, token.prepared, token.keyDataHex, sigData);
      return json(200, result);
    }),
  };
}

export type DemoHandlers = ReturnType<typeof createDemoHandlers>;

export { readDemoServerConfig };
