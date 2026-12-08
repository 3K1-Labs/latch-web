import { DemoError, type CreateAccountOptions, type DemoAccount, type RestoreOptions } from "./adapter";
import { LiveDemoAdapter, type AccountStateJSON, type LiveConfig, type LiveEnvironment, type StoredAccount } from "./live-adapter";
import { browserPqKeyStore, generatePqKey, signDigest, type PqKeyRecord, type PqKeyStore } from "./pq-key";
import { b64uEncode, hexDecode } from "./webauthn-codec";

/**
 * The post-quantum account, beside the passkey one: the same journey on
 * Stellar testnet (fund, spending limit, send, blocked send), but the
 * account's only signer is an ML-DSA-65 key generated and kept in this
 * browser (pq-key.ts). The server deploys the account through the demo
 * factory (latch-contracts demo/demo-account-factory) and checks every
 * signature with the ML-DSA verifier, exactly as it does for passkeys.
 *
 * Differences from the passkey flow: no passkey prompt (signing happens in
 * the page), no sign-in on another device (the key lives only here), and
 * "Start a new account" deletes the key, so the old account can't be used
 * again. Fees are still paid by the demo's classical (Ed25519) bundler key.
 */
export class PqDemoAdapter extends LiveDemoAdapter {
  override readonly scheme = "mldsa" as const;

  constructor(
    config: LiveConfig,
    env: Partial<LiveEnvironment> = {},
    private readonly keys: PqKeyStore = browserPqKeyStore(),
  ) {
    super(config, env);
  }

  override async createAccount(options: CreateAccountOptions = {}): Promise<DemoAccount> {
    this.assertKeyStore("Nothing was created.");
    // A key without an account (a deploy that failed earlier) is reused, so "Try again" gets the same account.
    let record: PqKeyRecord | null;
    try {
      record = await this.keys.load();
    } catch {
      // Unreadable is not "no key": a new key here could replace the key of a deployed account.
      throw new DemoError("key_unavailable", "This browser couldn’t read its post-quantum key. Try again. Nothing was created.");
    }
    if (record?.address) {
      // Replacing this key would lose that account for good.
      throw new DemoError(
        "account_exists",
        "This browser already has a post-quantum account. Use Check to restore it, or Start over to delete it first. Nothing was created.",
      );
    }
    if (!record) {
      const key = await generatePqKey();
      record = { seed: key.seed, keyDataHex: key.keyDataHex, address: null };
      try {
        await this.keys.save(record);
      } catch {
        throw new DemoError("key_unavailable", "This browser couldn’t store your post-quantum key. Nothing was created.");
      }
    }
    options.onStep?.("passkey");

    let created: { address: string };
    try {
      created = await this.api<{ address: string }>("POST", "/pq/account", { keyDataHex: record.keyDataHex });
    } catch (error) {
      const failed = this.networkError(error, "Your key is kept in this browser; try again to finish.");
      throw new DemoError("account_deploy_failed", `Your account wasn’t created. ${failed.message}`, { nothingHappened: false });
    }
    options.onStep?.("account");
    options.onStep?.("signer");

    await this.keys.save({ ...record, address: created.address }).catch(() => {
      /* The account exists; without storage this browser just can't sign for it after a reload. */
    });
    return { address: created.address, credentialId: record.keyDataHex };
  }

  /** The account whose key is in this browser. There is no other device to sign in from, so `prompt` changes nothing. */
  override async restoreSession(options: RestoreOptions = {}): Promise<DemoAccount | null> {
    void options;
    const stored = await this.loadAccount();
    if (!stored) return null;
    const state = await this.api<AccountStateJSON>("GET", `/account?${new URLSearchParams({ address: stored.address })}`).catch((error: unknown) => {
      throw this.networkError(error, "Nothing changed.");
    });
    return state.deployed ? { address: stored.address, credentialId: stored.credentialId } : null;
  }

  /** Deletes the key: the account stays on testnet, but nothing can sign for it any more. */
  override async reset(): Promise<void> {
    await this.keys.clear().catch(() => {});
  }

  protected override async loadAccount(): Promise<StoredAccount | null> {
    if (!this.keys.available()) return null;
    let record: PqKeyRecord | null;
    try {
      record = await this.keys.load();
    } catch {
      // A failed read must not look like "no key": the page would then offer to create a new account over it.
      throw new DemoError("key_unavailable", "This browser couldn’t read its post-quantum key right now. Nothing changed; try again.");
    }
    if (!record?.address) return null;
    return { address: record.address, credentialId: record.keyDataHex, keyDataHex: record.keyDataHex };
  }

  protected override async assertCanSign(nothing: string): Promise<void> {
    this.assertKeyStore(nothing);
  }

  /** ML-DSA-65 over the server's auth digest; the server builds MlDsaSigData from the key and signature. */
  protected override async signDigest(stored: StoredAccount, authDigestHex: string, nothing: string): Promise<Record<string, unknown>> {
    const record = await this.keys.load().catch(() => null);
    if (!record || record.keyDataHex !== stored.keyDataHex) throw this.noAccountError(nothing);
    const { publicKey, signature } = await signDigest(record.seed, hexDecode(authDigestHex));
    record.seed.fill(0);
    return { mldsa: { publicKey: b64uEncode(publicKey), signature: b64uEncode(signature) } };
  }

  protected override noAccountError(nothing: string): DemoError {
    return new DemoError("key_unavailable", `This browser doesn’t have the key for this account. ${nothing}`);
  }

  private assertKeyStore(nothing: string) {
    if (!this.keys.available()) throw new DemoError("key_unavailable", `This browser can’t keep a post-quantum key. ${nothing}`);
  }
}
