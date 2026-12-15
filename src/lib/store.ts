import type { Campaign } from "./types";

/**
 * Campaign storage. Neon Postgres when DATABASE_URL is set; in-memory otherwise (tests, local).
 * Each campaign is one JSON document, updated under a row lock so concurrent replies can't clobber it.
 */

type Pool = import("pg").Pool;
let pool: Pool | null = null;
let ready: Promise<void> | null = null;

const mem = {
  campaigns: new Map<string, Campaign>(),
  dnc: new Set<string>(),
  seen: new Set<string>(),
};

export function usingDb(): boolean {
  return !!process.env.DATABASE_URL && process.env.DB_DISABLED !== "1";
}

async function db(): Promise<Pool> {
  if (!pool) {
    const { Pool } = await import("pg");
    pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3, ssl: { rejectUnauthorized: false } });
  }
  if (!ready) {
    const p = pool;
    ready = (async () => {
      await p.query(`CREATE TABLE IF NOT EXISTS campaigns (id text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), doc jsonb NOT NULL)`);
      await p.query(`CREATE TABLE IF NOT EXISTS dnc (email text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now())`);
      await p.query(`CREATE TABLE IF NOT EXISTS inbound_seen (id text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now())`);
    })().catch((e) => { ready = null; throw e; });
  }
  await ready;
  return pool;
}

export async function insertCampaign(c: Campaign): Promise<void> {
  if (!usingDb()) { mem.campaigns.set(c.id, structuredClone(c)); return; }
  const p = await db();
  await p.query(`INSERT INTO campaigns (id, created_at, doc) VALUES ($1, $2, $3)`, [c.id, c.created_at, c]);
}

export async function getCampaign(id: string): Promise<Campaign | null> {
  if (!usingDb()) { const c = mem.campaigns.get(id); return c ? structuredClone(c) : null; }
  const p = await db();
  const r = await p.query(`SELECT doc FROM campaigns WHERE id = $1`, [id]);
  return r.rows[0]?.doc ?? null;
}

export async function listCampaigns(limit = 20): Promise<Campaign[]> {
  if (!usingDb()) return [...mem.campaigns.values()].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit).map((c) => structuredClone(c));
  const p = await db();
  const r = await p.query(`SELECT doc FROM campaigns ORDER BY created_at DESC LIMIT $1`, [limit]);
  return r.rows.map((x) => x.doc);
}

/** Campaigns that may still need a tick (no summary yet). */
export async function openCampaignIds(): Promise<string[]> {
  if (!usingDb()) return [...mem.campaigns.values()].filter((c) => !c.summary).map((c) => c.id);
  const p = await db();
  const r = await p.query(`SELECT id FROM campaigns WHERE doc->'summary' IS NULL OR doc->>'summary' IS NULL ORDER BY created_at DESC LIMIT 50`);
  return r.rows.map((x) => x.id);
}

/** Loads, lets fn change the campaign, saves. Serialised per campaign. */
export async function updateCampaign<T>(id: string, fn: (c: Campaign) => Promise<T> | T): Promise<{ campaign: Campaign; result: T } | null> {
  if (!usingDb()) {
    const cur = mem.campaigns.get(id);
    if (!cur) return null;
    const c = structuredClone(cur);
    const result = await fn(c);
    mem.campaigns.set(id, structuredClone(c));
    return { campaign: c, result };
  }
  const p = await db();
  const client = await p.connect();
  try {
    await client.query("BEGIN");
    const r = await client.query(`SELECT doc FROM campaigns WHERE id = $1 FOR UPDATE`, [id]);
    if (!r.rows[0]) { await client.query("ROLLBACK"); return null; }
    const c: Campaign = r.rows[0].doc;
    const result = await fn(c);
    await client.query(`UPDATE campaigns SET doc = $2, updated_at = now() WHERE id = $1`, [id, c]);
    await client.query("COMMIT");
    return { campaign: c, result };
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

export async function addDnc(email: string): Promise<void> {
  const e = email.toLowerCase();
  if (!usingDb()) { mem.dnc.add(e); return; }
  const p = await db();
  await p.query(`INSERT INTO dnc (email) VALUES ($1) ON CONFLICT DO NOTHING`, [e]);
}

export async function isDnc(email: string): Promise<boolean> {
  const e = email.toLowerCase();
  if (!usingDb()) return mem.dnc.has(e);
  const p = await db();
  const r = await p.query(`SELECT 1 FROM dnc WHERE email = $1`, [e]);
  return r.rowCount! > 0;
}

export async function isInboundSeen(id: string): Promise<boolean> {
  if (!usingDb()) return mem.seen.has(id);
  const p = await db();
  const r = await p.query(`SELECT 1 FROM inbound_seen WHERE id = $1`, [id]);
  return (r.rowCount ?? 0) > 0;
}

/** Returns true the first time an inbound id is seen (webhook retries are ignored). */
export async function markInboundSeen(id: string): Promise<boolean> {
  if (!usingDb()) { if (mem.seen.has(id)) return false; mem.seen.add(id); return true; }
  const p = await db();
  const r = await p.query(`INSERT INTO inbound_seen (id) VALUES ($1) ON CONFLICT DO NOTHING`, [id]);
  return r.rowCount === 1;
}

/** Finds the newest campaign holding this invite id (optionally for a given creator email). */
export async function findCampaignForInvite(inviteId: string, fromEmail?: string): Promise<string | null> {
  const match = (c: Campaign) => c.invites.some((r) => r.invite.invite_id.toLowerCase() === inviteId.toLowerCase() && (!fromEmail || r.creator.email === fromEmail.toLowerCase()));
  if (!usingDb()) {
    const all = [...mem.campaigns.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
    return all.find(match)?.id ?? null;
  }
  const p = await db();
  const r = await p.query(`SELECT doc FROM campaigns ORDER BY created_at DESC LIMIT 100`);
  for (const row of r.rows) if (match(row.doc)) return row.doc.id;
  return null;
}

export function resetMemoryStore() {
  mem.campaigns.clear(); mem.dnc.clear(); mem.seen.clear();
}
