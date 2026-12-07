import { timingSafeEqual } from "node:crypto";

const same = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
const bearer = (req: Request) => /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1]?.trim() ?? "";

/** One of `CE_API_KEY` (comma-separated, each at least 16 characters). No keys set: nobody gets in. */
export function keyOk(got: string): boolean {
  const keys = (process.env.CE_API_KEY ?? "").split(",").map((k) => k.trim()).filter((k) => k.length >= 16);
  return !!got && keys.some((k) => same(got, k));
}

/** `Authorization: Bearer <key>`. */
export const apiKeyOk = (req: Request) => keyOk(bearer(req));

/** Vercel Cron sends `Authorization: Bearer $CRON_SECRET`. */
export function cronOk(req: Request): boolean {
  const s = process.env.CRON_SECRET;
  return !!s && same(bearer(req), s);
}

export const unauthorized = () => Response.json({ error: "unauthorized" }, { status: 401 });
