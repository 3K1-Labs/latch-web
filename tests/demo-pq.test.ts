import { describe, expect, test } from "bun:test";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { Keypair } from "@stellar/stellar-sdk";
import { DemoError } from "../lib/demo/adapter";
import type { LiveConfig } from "../lib/demo/live-adapter";
import { PqDemoAdapter } from "../lib/demo/pq-adapter";
import { generatePqKey, memoryPqKeyStore, MLDSA65_PUBLIC_KEY_BYTES, MLDSA65_SIGNATURE_BYTES, MLDSA_CONTEXT, sha256Hex, signDigest, type PqKeyStore } from "../lib/demo/pq-key";
import type { PreparedTx } from "../lib/demo/server/chain";
import { readDemoServerConfig, type DemoServerConfig } from "../lib/demo/server/config";
import { createDemoHandlers, type DemoHandlerDeps } from "../lib/demo/server/handlers";
import { encodeMlDsaSigData } from "../lib/demo/server/soroban-tx";
import { signToken } from "../lib/demo/server/token";
import { b64uDecode, b64uEncode, hexDecode } from "../lib/demo/webauthn-codec";

const SECRET = Keypair.random().secret();
const ACCOUNT = "CDK44EDWIUM6JTSAHPAMBFNMICGQLTBGUD3LAP7NF47Q6VBVUSPSCJIL";
const RECIPIENT = "GBRTN33C4X3QJOJX7C3GOCHY4GMXWYLGMGIF74QA57QAO6UYQUBIT6FM";
const ORIGIN = "https://demo.uselatch.app";
const DIGEST_HEX = "ab".repeat(32);
const PREPARED: PreparedTx = { hostFunctionXdr: "AA", authEntriesXdr: ["AA"], smartAccountIndex: 0, contextRuleIds: [1], authDigestHex: DIGEST_HEX };
const config: DemoServerConfig = { ...readDemoServerConfig({ DEMO_BUNDLER_SECRET: SECRET }), rpId: "demo.uselatch.app", origin: ORIGIN };

/** A fixed seed, so the key is the same in every run. */
const SEED = new Uint8Array(32).fill(7);
const KEY = await generatePqKey(() => new Uint8Array(SEED));

describe("ML-DSA-65 key", () => {
  test("key data is sha256 of the public key; signatures verify with the latch context", async () => {
    expect(KEY.publicKey.length).toBe(MLDSA65_PUBLIC_KEY_BYTES);
    expect(KEY.keyDataHex).toBe(await sha256Hex(KEY.publicKey));
    const digest = hexDecode(DIGEST_HEX);
    const { publicKey, signature } = await signDigest(SEED, digest);
    expect(signature.length).toBe(MLDSA65_SIGNATURE_BYTES);
    expect(publicKey).toEqual(KEY.publicKey);
    const context = new TextEncoder().encode(MLDSA_CONTEXT);
    expect(ml_dsa65.verify(signature, digest, publicKey, { context })).toBe(true);
    // Another context (another product's format) or another digest doesn't verify.
    expect(ml_dsa65.verify(signature, digest, publicKey, { context: new TextEncoder().encode("other-mldsa-v1") })).toBe(false);
    expect(ml_dsa65.verify(signature, hexDecode("cd".repeat(32)), publicKey, { context })).toBe(false);
  });

  test("MlDsaSigData is the XDR map the verifier reads (public_key, signature)", () => {
    const encoded = encodeMlDsaSigData(new Uint8Array(MLDSA65_PUBLIC_KEY_BYTES), new Uint8Array(MLDSA65_SIGNATURE_BYTES));
    expect(encoded.length).toBe(5332);
  });
});

/* ---- server ---------------------------------------------------------------- */

function request(path: string, body?: unknown, headers: Record<string, string> = { origin: ORIGIN }) {
  return new Request(`${ORIGIN}/api/demo${path}`, body === undefined ? { headers } : { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body) });
}

function server(chain: Partial<DemoHandlerDeps["chain"]> = {}) {
  const calls: unknown[][] = [];
  const unexpected = (name: string) => async () => {
    throw new Error(`unexpected ${name}`);
  };
  const handlers = createDemoHandlers({
    config: () => config,
    log: () => {},
    store: { save: unexpected("save"), find: async () => null, updateSignCount: unexpected("updateSignCount") },
    chain: {
      deployAccount: async (...args: unknown[]) => {
        calls.push(["deploy", ...args.slice(1)]);
        return ACCOUNT;
      },
      ...chain,
    } as DemoHandlerDeps["chain"],
    passkeys: {} as DemoHandlerDeps["passkeys"],
  });
  return { handlers, calls };
}

const mldsaToken = () => signToken({ purpose: "tx", keyDataHex: KEY.keyDataHex, scheme: "mldsa", prepared: PREPARED }, SECRET, 60_000);

describe("post-quantum API", () => {
  test("pq/account deploys through the demo factory with the ML-DSA signer", async () => {
    const { handlers, calls } = server();
    const response = await handlers.pqAccount(request("/pq/account", { keyDataHex: KEY.keyDataHex.toUpperCase() }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ address: ACCOUNT, keyDataHex: KEY.keyDataHex });
    expect(calls).toEqual([["deploy", KEY.keyDataHex, "mldsa"]]);
  });

  test("pq/account refuses other origins, passkey-shaped key data, and reports a failed deploy", async () => {
    const { handlers, calls } = server();
    expect((await handlers.pqAccount(request("/pq/account", { keyDataHex: KEY.keyDataHex }, { origin: "https://evil.example" }))).status).toBe(403);
    expect((await handlers.pqAccount(request("/pq/account", { keyDataHex: "04" + "11".repeat(64) }))).status).toBe(400);
    expect(calls).toEqual([]);

    const failing = server({
      deployAccount: async () => {
        throw new Error("boom");
      },
    });
    const response = await failing.handlers.pqAccount(request("/pq/account", { keyDataHex: KEY.keyDataHex }));
    expect(response.status).toBe(502);
    expect((await response.json()).code).toBe("account_deploy_failed");
  });

  test("pq/account is rate limited per client and per instance", async () => {
    let now = 0;
    // Handlers with a controllable clock.
    const calls: unknown[] = [];
    const limited = createDemoHandlers({
      config: () => config,
      log: () => {},
      now: () => now,
      store: { save: async () => {}, find: async () => null, updateSignCount: async () => {} },
      chain: { deployAccount: async () => (calls.push(1), ACCOUNT) } as unknown as DemoHandlerDeps["chain"],
      passkeys: {} as DemoHandlerDeps["passkeys"],
    });
    const from = (ip: string) => request("/pq/account", { keyDataHex: KEY.keyDataHex }, { origin: ORIGIN, "x-real-ip": ip });
    for (let i = 0; i < 3; i++) expect((await limited.pqAccount(from("1.1.1.1"))).status).toBe(200);
    const refused = await limited.pqAccount(from("1.1.1.1"));
    expect(refused.status).toBe(429);
    expect(await refused.json()).toMatchObject({ code: "rate_limited", retryAfterSeconds: 600 });
    expect(calls.length).toBe(3);
    // Another client still gets through, until the instance-wide cap.
    for (let i = 0; i < 17; i++) expect((await limited.pqAccount(from(`2.2.2.${i}`))).status).toBe(200);
    expect((await limited.pqAccount(from("3.3.3.3"))).status).toBe(429);
    // The window rolls over.
    now += 10 * 60 * 1000;
    expect((await limited.pqAccount(from("1.1.1.1"))).status).toBe(200);
  });

  test("account and prepare pass the scheme to the chain; the token carries it", async () => {
    const seen: string[] = [];
    const { handlers } = server({
      readAccountState: async (_c, _a, key, scheme) => {
        seen.push(`read ${key} ${scheme}`);
        return { deployed: true, balanceStroops: BigInt(1), rule: null, usedStroops: BigInt(0) };
      },
      prepareSend: async (_c, _a, key, _to, _amount, scheme) => {
        seen.push(`send ${key} ${scheme}`);
        return PREPARED;
      },
    });
    const query = new URLSearchParams({ address: ACCOUNT, keyDataHex: KEY.keyDataHex, scheme: "mldsa" });
    expect((await handlers.account(request(`/account?${query}`))).status).toBe(200);
    const prepared = await handlers.prepare(request("/prepare", { action: "send", scheme: "mldsa", address: ACCOUNT, keyDataHex: KEY.keyDataHex, to: RECIPIENT, amountStroops: "1" }));
    expect(prepared.status).toBe(200);
    expect(seen).toEqual([`read ${KEY.keyDataHex} mldsa`, `send ${KEY.keyDataHex} mldsa`]);

    const unknown = await handlers.prepare(request("/prepare", { action: "send", scheme: "rsa", address: ACCOUNT, keyDataHex: KEY.keyDataHex, to: RECIPIENT, amountStroops: "1" }));
    expect(unknown.status).toBe(400);
  });

  test("submit builds MlDsaSigData from the key and signature", async () => {
    let sigData: Uint8Array | null = null;
    const { handlers } = server({
      submitSigned: async (_c, prepared, key, data, scheme) => {
        expect(prepared).toEqual(PREPARED);
        expect(key).toBe(KEY.keyDataHex);
        expect(scheme).toBe("mldsa");
        sigData = data;
        return { hash: "h", status: "success" as const };
      },
    });
    const { publicKey, signature } = await signDigest(SEED, hexDecode(DIGEST_HEX));
    const response = await handlers.submit(request("/submit", { token: mldsaToken(), mldsa: { publicKey: b64uEncode(publicKey), signature: b64uEncode(signature) } }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ hash: "h", status: "success" });
    expect(sigData!).toEqual(encodeMlDsaSigData(publicKey, signature));
  });

  test("submit refuses a key that isn't the account's signer, and wrong sizes", async () => {
    const { handlers } = server();
    const other = await generatePqKey(() => new Uint8Array(32).fill(9));
    const { signature } = await signDigest(new Uint8Array(32).fill(9), hexDecode(DIGEST_HEX));
    const mismatch = await handlers.submit(request("/submit", { token: mldsaToken(), mldsa: { publicKey: b64uEncode(other.publicKey), signature: b64uEncode(signature) } }));
    expect(mismatch.status).toBe(400);
    expect((await mismatch.json()).message).toContain("signer");

    const short = await handlers.submit(request("/submit", { token: mldsaToken(), mldsa: { publicKey: b64uEncode(KEY.publicKey), signature: b64uEncode(signature.slice(1)) } }));
    expect(short.status).toBe(400);
    const missing = await handlers.submit(request("/submit", { token: mldsaToken() }));
    expect(missing.status).toBe(400);
  });
});

/* ---- browser adapter ------------------------------------------------------- */

const liveConfig: LiveConfig = { apiUrl: "/api/demo", friendbotUrl: "https://friendbot.example", rpcUrl: "https://rpc.example", explorerTxUrl: "https://x/tx" };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

type Handler = (body: Record<string, unknown> | undefined, url: string) => Response | Promise<Response>;

function adapter(routes: Record<string, Handler>, keys: PqKeyStore = memoryPqKeyStore()) {
  const requests: { key: string; url: string; body?: Record<string, unknown> }[] = [];
  const fetch = async (input: string, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${input.split("?")[0]}`;
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
    requests.push({ key, url: input, body });
    const handler = routes[key];
    if (!handler) throw new Error(`unexpected request ${key}`);
    return handler(body, input);
  };
  // No passkey support at all: the post-quantum flow must not need it.
  const pq = new PqDemoAdapter(liveConfig, { fetch, credentials: undefined, hostname: "preview.vercel.app", protocol: "https:", sleep: async () => {} }, keys);
  return { pq, requests, keys };
}

describe("PqDemoAdapter", () => {
  test("creates the account with a new key, without any passkey", async () => {
    const steps: string[] = [];
    const { pq, requests, keys } = adapter({ "POST /api/demo/pq/account": (body) => json(200, { address: ACCOUNT, keyDataHex: body?.keyDataHex }) });
    const account = await pq.createAccount({ onStep: (step) => void steps.push(step) });
    expect(account.address).toBe(ACCOUNT);
    expect(steps).toEqual(["passkey", "account", "signer"]);
    const record = await keys.load();
    expect(record?.address).toBe(ACCOUNT);
    expect(requests[0].body).toEqual({ keyDataHex: record!.keyDataHex });
    expect(record!.keyDataHex).toBe(await sha256Hex(ml_dsa65.keygen(record!.seed).publicKey));
  });

  test("a failed deploy keeps the key, and trying again reuses it", async () => {
    let fail = true;
    const { pq, requests } = adapter({ "POST /api/demo/pq/account": (body) => (fail ? json(502, { code: "account_deploy_failed", message: "x" }) : json(200, { address: ACCOUNT, keyDataHex: body?.keyDataHex })) });
    await expect(pq.createAccount()).rejects.toMatchObject({ code: "account_deploy_failed" });
    fail = false;
    await pq.createAccount();
    expect(requests[1].body).toEqual(requests[0].body);
  });

  test("a rate-limited deploy says so (not that the server couldn't be reached) and keeps the key", async () => {
    const { pq, keys } = adapter({ "POST /api/demo/pq/account": () => json(429, { code: "rate_limited", message: "x" }) });
    const error = await pq.createAccount().catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "account_deploy_failed" });
    expect((error as Error).message).toContain("Too many requests from here");
    expect((await keys.load())?.address).toBeNull();
  });

  test("never replaces the key of a deployed account", async () => {
    const keys = memoryPqKeyStore({ seed: new Uint8Array(SEED), keyDataHex: KEY.keyDataHex, address: ACCOUNT });
    const { pq, requests } = adapter({}, keys);
    await expect(pq.createAccount()).rejects.toMatchObject({ code: "account_exists" });
    expect((await keys.load())?.keyDataHex).toBe(KEY.keyDataHex);
    expect(requests).toEqual([]);
  });

  test("a key store that can't be read is an error, not a missing key", async () => {
    const saved: unknown[] = [];
    const broken: PqKeyStore = {
      available: () => true,
      load: async () => {
        throw new Error("IndexedDB hiccup");
      },
      save: async (record) => void saved.push(record),
      clear: async () => {},
    };
    const { pq, requests } = adapter({}, broken);
    await expect(pq.createAccount()).rejects.toMatchObject({ code: "key_unavailable" });
    expect(saved).toEqual([]);
    // Restoring must fail loudly too, so the page offers "Retry" instead of "Create a new account".
    await expect(pq.restoreSession()).rejects.toMatchObject({ code: "key_unavailable" });
    expect(requests).toEqual([]);
  });

  test("sends with an ML-DSA signature the server can check", async () => {
    const keys = memoryPqKeyStore({ seed: new Uint8Array(SEED), keyDataHex: KEY.keyDataHex, address: ACCOUNT });
    const { pq, requests } = adapter(
      {
        "POST /api/demo/prepare": () => json(200, { token: "t", authDigestHex: DIGEST_HEX }),
        "POST /api/demo/submit": () => json(200, { hash: "h", status: "success" }),
      },
      keys,
    );
    const account = { address: ACCOUNT, credentialId: KEY.keyDataHex };
    await pq.send({ account, to: RECIPIENT, amountStroops: BigInt(10_000_000) });
    const prepare = requests.find((r) => r.key === "POST /api/demo/prepare")!;
    expect(prepare.body).toMatchObject({ scheme: "mldsa", keyDataHex: KEY.keyDataHex });
    const submit = requests.find((r) => r.key === "POST /api/demo/submit")!.body as { mldsa: { publicKey: string; signature: string } };
    const publicKey: Uint8Array = b64uDecode(submit.mldsa.publicKey);
    expect(publicKey).toEqual(KEY.publicKey);
    expect(ml_dsa65.verify(b64uDecode(submit.mldsa.signature), hexDecode(DIGEST_HEX), publicKey, { context: new TextEncoder().encode(MLDSA_CONTEXT) })).toBe(true);
  });

  test("restores from this browser's key; reset deletes it", async () => {
    const keys = memoryPqKeyStore({ seed: new Uint8Array(SEED), keyDataHex: KEY.keyDataHex, address: ACCOUNT });
    const { pq, requests } = adapter({ "GET /api/demo/account": () => json(200, { deployed: true, balanceStroops: "0", rule: null, usedStroops: "0" }) }, keys);
    expect((await pq.restoreSession())?.address).toBe(ACCOUNT);
    expect(requests[0].url).toContain(`address=${ACCOUNT}`);
    await pq.reset();
    expect(await keys.load()).toBeNull();
    expect(await pq.restoreSession()).toBeNull();
  });

  test("without the key, sending is key_unavailable and nothing is prepared", async () => {
    const { pq, requests } = adapter({});
    const error = await pq.send({ account: { address: ACCOUNT, credentialId: KEY.keyDataHex }, to: RECIPIENT, amountStroops: BigInt(1) }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DemoError);
    expect((error as DemoError).code).toBe("key_unavailable");
    expect(requests).toEqual([]);
  });
});
