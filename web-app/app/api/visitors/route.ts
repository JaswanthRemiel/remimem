import { createHash } from 'node:crypto';

// Counts visitors in Redis over its REST API (Upstash; set the env vars as Worker secrets). Each visitor
// counts once a day: a hash of their address and the date is kept for 24 hours, never the address
// itself, and no cookie is set. Without a store configured, the count is null and the page hides it.
export const dynamic = 'force-dynamic';

const KEY = 'remimem:visitors';
const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;

async function redis(command: (string | number)[]): Promise<unknown> {
  const res = await fetch(url as string, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(command),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`redis ${res.status}`);
  return ((await res.json()) as { result: unknown }).result;
}

const reply = (count: number | null) =>
  Response.json({ count }, { headers: { 'cache-control': 'no-store' } });

/** The current count, without counting this request. */
export async function GET(): Promise<Response> {
  if (!url || !token) return reply(null);
  try {
    return reply(Number((await redis(['GET', KEY])) ?? 0));
  } catch {
    return reply(null);
  }
}

/** Counts this visitor, once a day, and returns the count. */
export async function POST(request: Request): Promise<Response> {
  if (!url || !token) return reply(null);
  const address =
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown';
  const day = new Date().toISOString().slice(0, 10);
  const seen = createHash('sha256').update(`${KEY}:${day}:${address}`).digest('hex').slice(0, 32);
  try {
    // shortcut: anyone can call this, but each address counts once a day; add a rate limit if the
    // count is ever gamed.
    const first = (await redis(['SET', `${KEY}:seen:${seen}`, 1, 'NX', 'EX', 86_400])) === 'OK';
    const count = first ? await redis(['INCR', KEY]) : await redis(['GET', KEY]);
    return reply(Number(count ?? 0));
  } catch {
    return reply(null);
  }
}
