/**
 * Server configuration for /demo's API routes (app/api/demo/*). This is the
 * latch-playground setup: the page and its API are one app, a bundler key
 * pays every fee, and passkeys belong to the host the demo runs on.
 *
 * Contract defaults are the testnet deployments latch-playground and
 * latch-api's testnet config both use (latch/.env.local, latch-api/.env.staging).
 */
import { Networks } from "@stellar/stellar-sdk";
import { SPENDING_LIMIT_POLICY_ADDRESS } from "../constants";

/** The Latch wallet's passkey RP ID. The demo must never register passkeys under it. */
export const WALLET_RP_ID = "uselatch.app";

export interface DemoServerConfig {
  rpcUrl: string;
  networkPassphrase: string;
  factoryAddress: string;
  webauthnVerifierAddress: string;
  /**
   * Post-quantum accounts: the demo account factory (latch-contracts
   * demo/demo-account-factory) with the ML-DSA-65 verifier
   * (demo/mldsa-verifier) as its MlDsa65 signer's verifier.
   */
  pqFactoryAddress: string;
  mldsaVerifierAddress: string;
  policyAddress: string;
  /** Testnet secret key of the account that pays every fee (latch-playground's BUNDLER_SECRET). */
  bundlerSecret: string;
  /** Explicit passkey RP ID / origin. When unset, both come from the request's host (previews, localhost). */
  rpId?: string;
  origin?: string;
}

export class DemoConfigError extends Error {}

type Env = Record<string, string | undefined>;

export function readDemoServerConfig(env: Env = process.env): DemoServerConfig {
  const bundlerSecret = env.DEMO_BUNDLER_SECRET?.trim();
  if (!bundlerSecret) throw new DemoConfigError("DEMO_BUNDLER_SECRET is not set");
  return {
    rpcUrl: (env.DEMO_RPC_URL || "https://soroban-testnet.stellar.org").replace(/\/+$/, ""),
    // Testnet only, on purpose: nothing here can touch mainnet.
    networkPassphrase: Networks.TESTNET,
    factoryAddress: env.DEMO_FACTORY_ADDRESS || "CABA6ERCFZRZXZV5EYQCFB5AQMHMAIEOB5TCN7JWHMK3HWUZJCJNUZRR",
    webauthnVerifierAddress: env.DEMO_WEBAUTHN_VERIFIER_ADDRESS || "CDBBGLSWWHWK52REY7GK5HWAQGAJJ4GP5O75LOM3F4INN6W4KT6DPBVY",
    pqFactoryAddress: env.DEMO_PQ_FACTORY_ADDRESS || "CBJVHO4G6UNPS7B5PFNIOZQRCRQ425ULBJ2LV256AD6KQSB4NEDF7QHF",
    mldsaVerifierAddress: env.DEMO_MLDSA_VERIFIER_ADDRESS || "CANULMIBYMDFUYPEIWRTZ3YCH5EAPJ6QL7CXWB4LNCFAGMDK33J7W4J5",
    policyAddress: SPENDING_LIMIT_POLICY_ADDRESS,
    bundlerSecret,
    rpId: env.DEMO_WEBAUTHN_RP_ID?.trim() || undefined,
    origin: env.DEMO_WEBAUTHN_ORIGIN?.trim().replace(/\/+$/, "") || undefined,
  };
}

/**
 * Passkey RP ID and expected origin for a request. Explicit settings win
 * (production: demo.uselatch.app); otherwise the request's own host, as in
 * latch-playground, so previews and localhost work with real passkeys.
 * Refuses the wallet's RP ID so demo passkeys never sit next to wallet ones.
 */
export function resolveRelyingParty(request: Request, config: Pick<DemoServerConfig, "rpId" | "origin">): { rpId: string; origin: string } {
  const host = requestHost(request);
  const rpId = config.rpId ?? host.split(":")[0];
  const origin = requestOrigin(request, config);
  if (rpId === WALLET_RP_ID) {
    throw new DemoConfigError(`The demo can't use ${WALLET_RP_ID} for passkeys; serve it from its own host (e.g. demo.uselatch.app).`);
  }
  return { rpId, origin };
}

function requestHost(request: Request): string {
  return request.headers.get("x-forwarded-host")?.split(",")[0].trim() || request.headers.get("host") || new URL(request.url).host;
}

/**
 * The page origin the demo's write routes accept: the configured origin, else
 * the request's own. Post-quantum routes use this alone: with no passkeys
 * involved, they don't need (or refuse) a relying party.
 */
export function requestOrigin(request: Request, config: Pick<DemoServerConfig, "origin">): string {
  if (config.origin) return config.origin;
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0].trim() || new URL(request.url).protocol.replace(/:$/, "");
  return `${proto}://${requestHost(request)}`;
}
