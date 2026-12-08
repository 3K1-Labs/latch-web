/**
 * The post-quantum account's key: ML-DSA-65 (FIPS 204), generated and kept in
 * this browser. The demo's server never sees the private key; it receives the
 * public key and a signature over the digest it asked for.
 *
 * Storage: the 32-byte seed the key derives from, in IndexedDB, encrypted
 * with an AES-GCM key that is itself a non-extractable WebCrypto key in the
 * same database. That keeps the raw seed out of devtools storage views and
 * casual disk reads. It does not protect against script running on this page
 * (that script could ask the browser to decrypt it), so it is testnet-demo
 * grade, not wallet grade.
 *
 * Signing format (latch-contracts demo/mldsa-verifier): pure ML-DSA-65 over
 * the 32-byte auth digest, context "latch-mldsa-v1"; the account stores
 * sha256(public key) as the signer's key data.
 */

import { MLDSA65_PUBLIC_KEY_BYTES, MLDSA65_SIGNATURE_BYTES } from "./constants";

export { MLDSA65_PUBLIC_KEY_BYTES, MLDSA65_SIGNATURE_BYTES };
export const MLDSA_CONTEXT = "latch-mldsa-v1";

/** What is kept for the account: the seed, its key data and (once deployed) the account address. */
export interface PqKeyRecord {
  seed: Uint8Array;
  keyDataHex: string;
  address: string | null;
}

export interface PqKeyStore {
  /** False when this browser can't keep the key (no IndexedDB or WebCrypto). */
  available(): boolean;
  load(): Promise<PqKeyRecord | null>;
  save(record: PqKeyRecord): Promise<void>;
  clear(): Promise<void>;
}

/* ---- ML-DSA -------------------------------------------------------------- */

/** Loaded on first use, so the passkey flow never downloads it. */
async function mlDsa65() {
  const { ml_dsa65 } = await import("@noble/post-quantum/ml-dsa.js");
  return ml_dsa65;
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource)));
}

/** A fresh seed and the key data the account will store for it. */
export async function generatePqKey(randomBytes: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): Promise<{
  seed: Uint8Array;
  publicKey: Uint8Array;
  keyDataHex: string;
}> {
  const seed = randomBytes(32);
  const { publicKey } = (await mlDsa65()).keygen(seed);
  return { seed, publicKey, keyDataHex: await sha256Hex(publicKey) };
}

/** Sign the server's auth digest. Returns the public key too: the verifier needs both. */
export async function signDigest(seed: Uint8Array, digest: Uint8Array): Promise<{ publicKey: Uint8Array; signature: Uint8Array }> {
  const mldsa = await mlDsa65();
  const { publicKey, secretKey } = mldsa.keygen(seed);
  try {
    const signature = mldsa.sign(digest, secretKey, { context: new TextEncoder().encode(MLDSA_CONTEXT) });
    return { publicKey, signature };
  } finally {
    secretKey.fill(0);
  }
}

/* ---- storage --------------------------------------------------------------- */

const DB_NAME = "latch-demo-pq";
const STORE = "keys";
/** One account per browser, like the passkey flow's saved account. */
const RECORD_ID = "account-v1";

interface StoredRecord {
  wrapKey: CryptoKey;
  iv: Uint8Array;
  ciphertext: ArrayBuffer;
  keyDataHex: string;
  address: string | null;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** IndexedDB + WebCrypto store (the browser's). */
export function browserPqKeyStore(): PqKeyStore {
  return {
    available() {
      return typeof indexedDB !== "undefined" && typeof crypto !== "undefined" && !!crypto.subtle;
    },
    async load() {
      const stored = await withStore<StoredRecord | undefined>("readonly", (store) => store.get(RECORD_ID));
      if (!stored) return null;
      const seed = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: stored.iv as BufferSource }, stored.wrapKey, stored.ciphertext));
      return { seed, keyDataHex: stored.keyDataHex, address: stored.address };
    },
    async save(record) {
      // A new wrapping key per save: non-extractable, so it can only be used here, never read out.
      const wrapKey = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, wrapKey, record.seed as BufferSource);
      const stored: StoredRecord = { wrapKey, iv, ciphertext, keyDataHex: record.keyDataHex, address: record.address };
      await withStore("readwrite", (store) => store.put(stored, RECORD_ID));
    },
    async clear() {
      await withStore("readwrite", (store) => store.delete(RECORD_ID));
    },
  };
}

/** In-memory store, for tests and for browsers without IndexedDB (lost on reload). */
export function memoryPqKeyStore(initial: PqKeyRecord | null = null): PqKeyStore {
  let record = initial;
  return {
    available: () => true,
    load: async () => (record ? { ...record, seed: new Uint8Array(record.seed) } : null),
    save: async (next) => {
      record = { ...next, seed: new Uint8Array(next.seed) };
    },
    clear: async () => {
      record = null;
    },
  };
}
