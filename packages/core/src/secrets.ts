/**
 * Keys (API keys, the Google service account, Slack tokens).
 * Read order: environment variables first (a key set in the host's settings always wins), then the encrypted
 * secrets file in the store, which the settings page writes. Values are never logged: use mask().
 *
 * The secrets file is AES-256-GCM encrypted with a key derived from `secretKey` (the template passes CE_SECRET, or
 * else OWNER_PASSWORD: a store connected by the Deploy button has no access token of its own), so a copied store or a leaked file does not expose the keys.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { readJson, writeJson, type Store } from "./store/index.js";

export const SECRETS_PATH = "secrets.enc.json";

interface Sealed { v: 1; iv: string; tag: string; data: string }

const keyOf = (secretKey: string) => createHash("sha256").update("content-engineer/secrets/v1\0" + secretKey).digest();

export function seal(values: Record<string, string>, secretKey: string): Sealed {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", keyOf(secretKey), iv);
  const data = Buffer.concat([c.update(JSON.stringify(values), "utf8"), c.final()]);
  return { v: 1, iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), data: data.toString("base64") };
}

export function unseal(s: Sealed, secretKey: string): Record<string, string> {
  const d = createDecipheriv("aes-256-gcm", keyOf(secretKey), Buffer.from(s.iv, "base64"));
  d.setAuthTag(Buffer.from(s.tag, "base64"));
  try {
    return JSON.parse(Buffer.concat([d.update(Buffer.from(s.data, "base64")), d.final()]).toString("utf8"));
  } catch {
    throw new Error("The saved keys cannot be read: the secret they were saved with has changed. Enter the keys again on the settings page.");
  }
}

export class Secrets {
  private constructor(private readonly store: Store, private readonly secretKey: string, private saved: Record<string, string>,
    private readonly env: Record<string, string | undefined>) {}

  static async open(store: Store, secretKey: string, env: Record<string, string | undefined> = process.env): Promise<Secrets> {
    if (!secretKey) throw new Error("secretKey is required to read or write keys");
    const s = await readJson<Sealed>(store, SECRETS_PATH);
    return new Secrets(store, secretKey, s ? unseal(s, secretKey) : {}, env);
  }

  get(name: string): string | undefined {
    return this.env[name] || this.saved[name] || undefined;
  }
  /** Where a key comes from: the host's environment, the settings page, or nowhere. */
  source(name: string): "env" | "saved" | null {
    return this.env[name] ? "env" : this.saved[name] ? "saved" : null;
  }
  /** Save (or with an empty value, remove) keys entered on the settings page. */
  async set(values: Record<string, string>): Promise<void> {
    const next = { ...this.saved };
    for (const [k, v] of Object.entries(values)) if (v) next[k] = v; else delete next[k];
    await writeJson(this.store, SECRETS_PATH, seal(next, this.secretKey));
    this.saved = next;
  }
  /** Every known key value, for mask(). */
  values(): string[] {
    const names = new Set([...Object.keys(this.saved)]);
    return [...names].map((n) => this.get(n)).filter((v): v is string => !!v);
  }
}

/** Replace every secret value in text with ***. */
export function mask(text: string, secrets: Iterable<string>): string {
  let out = text;
  for (const s of secrets) if (s && s.length >= 6) out = out.split(s).join("***");
  return out;
}
