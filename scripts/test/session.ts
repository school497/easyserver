// Signing in on a bad network: a saved identity is never replaced, and recovery is automatic.
// Uses the real supabase-js against a fake auth server. Offline. Run: node scripts/test/run.mjs
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { OfflineError, SIGN_IN_LOST, ensureSession, isNetworkError, retryDelay } from '../../packages/core/src';

let n = 0;
const ok = (s: string) => console.log(`  ok ${++n}  ${s}`);

// supabase-js keeps retrying a token refresh for 30 seconds; run the clock 100× faster.
const realNow = Date.now;
const start = realNow();
Date.now = () => start + (realNow() - start) * 100;
const realTimeout = globalThis.setTimeout;
(globalThis as any).setTimeout = (fn: any, ms = 0, ...a: any[]) => realTimeout(fn, ms / 100, ...a);

type Mode = 'offline' | 'paused' | 'online' | 'revoked' | 'no-anon';
let mode: Mode = 'online';
const calls = { refresh: 0, signup: 0 };
const session = (id: string) => ({ access_token: 'a.b.c', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, user: { id, aud: 'authenticated' } });
const fakeFetch = async (url: any) => {
  const refresh = String(url).includes('grant_type=refresh_token');
  calls[refresh ? 'refresh' : 'signup']++;
  if (mode === 'offline') throw new TypeError('fetch failed');
  const reply = (status: number, body: any) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'X-Supabase-Api-Version': '2024-01-01' } });
  if (mode === 'paused') return reply(540, { message: 'Project paused' });
  if (refresh) return mode === 'revoked' ? reply(400, { code: 'refresh_token_not_found', message: 'Invalid Refresh Token' }) : reply(200, session('me'));
  return mode === 'no-anon' ? reply(422, { code: 'anonymous_provider_disabled', message: 'Anonymous sign-ins are disabled' }) : reply(200, session('new'));
};

function device(saved: boolean, store = new Map<string, string>()) {
  if (saved && !store.size) store.set('s', JSON.stringify({ ...session('me'), expires_at: Math.floor(Date.now() / 1000) - 100 }));
  const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
  const sb = createClient('https://example.test', 'k'.repeat(30), {
    auth: { storage, storageKey: 's', persistSession: true, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: fakeFetch as any },
    realtime: { transport: class {} as any },
  });
  return { sb, store };
}
const reset = (m: Mode) => {
  mode = m;
  calls.refresh = calls.signup = 0;
};

async function main() {
  reset('offline');
  const d = device(true);
  await assert.rejects(ensureSession(d.sb, { mayCreate: true }), OfflineError);
  assert.ok(calls.refresh > 0);
  assert.equal(calls.signup, 0);
  assert.ok(d.store.has('s'));
  mode = 'online';
  assert.equal(await ensureSession(device(true, d.store).sb, { mayCreate: true }), 'me'); // a new client, like the apps make
  assert.equal(calls.signup, 0);
  ok('offline with an expired sign-in: reports offline, keeps it, and is the same user once online');

  reset('revoked');
  await assert.rejects(ensureSession(device(true).sb, { mayCreate: false }), (e: Error) => e.message.startsWith(SIGN_IN_LOST));
  assert.equal(calls.signup, 0);
  ok('a server whose sign-in was revoked says so instead of becoming someone else');

  reset('offline');
  await assert.rejects(ensureSession(device(false).sb, { mayCreate: true }), OfflineError);
  reset('paused');
  await assert.rejects(ensureSession(device(false).sb, { mayCreate: true }), OfflineError);
  reset('no-anon');
  await assert.rejects(ensureSession(device(false).sb, { mayCreate: true }), /Allow anonymous sign-ins/);
  reset('online');
  assert.equal(await ensureSession(device(false).sb, { mayCreate: true }), 'new');
  ok('first launch: offline, paused database and disabled sign-ins each get the right message');

  assert.ok(isNetworkError({ message: 'TypeError: fetch failed', code: '' }, 0));
  assert.ok(!isNetworkError({ message: 'JSON object requested, multiple (or no) rows returned' }, 406));
  assert.deepEqual([0, 1, 2, 9].map(retryDelay), [3000, 6000, 12000, 60000]);
  ok('network errors are told apart from real ones; retries slow down to once a minute');
  console.log(`\n${n} sign-in checks passed`);
  process.exit(0);
}
main().catch((e) => {
  console.error('FAILED:', e);
  process.exit(1);
});
