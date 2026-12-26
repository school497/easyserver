/**
 * Anonymous sign-in shared by the client and the server agent. Each device's identity is its Supabase
 * session, so a network problem must never be mistaken for "not signed in": signing in again would
 * create a new user that can't see the servers it had before.
 */
/** Start of the message shown when this computer's saved sign-in is gone; the server app offers a reset. */
export const SIGN_IN_LOST = "This computer's sign-in is no longer valid";

export class OfflineError extends Error {
  constructor(detail?: string) {
    super(`Can't reach the EasyServer database. Check this computer's internet connection; EasyServer keeps trying.${detail ? ` (${detail})` : ''}`);
    this.name = 'OfflineError';
  }
}

/** True for "never got an answer" and for a database that is paused, starting or overloaded. */
export function isNetworkError(e: any, status: number | undefined = e?.status): boolean {
  if (!e) return false;
  if (e instanceof OfflineError || e.name === 'AuthRetryableFetchError') return true;
  if (status && status >= 500) return true;
  return !status && /fetch failed|failed to fetch|network|ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|socket/i.test(String(e.message ?? e));
}

/** Returns the signed-in user's id, signing in anonymously only when there is no saved session. */
export async function ensureSession(sb: { auth: any }, opts: { mayCreate: boolean }): Promise<string> {
  const { data, error } = await sb.auth.getSession();
  if (data?.session?.user) return data.session.user.id;
  if (isNetworkError(error)) throw new OfflineError(error.message);
  if (!opts.mayCreate) {
    throw new Error(`${SIGN_IN_LOST}, so it can't manage its server. Reset it (\`easyserver reset\` in a terminal), then set it up again. Plugins and their files stay on this computer.`);
  }
  const res = await sb.auth.signInAnonymously();
  if (!res.error) return res.data.user.id;
  if (isNetworkError(res.error)) throw new OfflineError(res.error.message);
  throw new Error(
    res.error.code === 'anonymous_provider_disabled'
      ? 'Supabase doesn\'t allow anonymous sign-ins. Turn on "Allow anonymous sign-ins" in Authentication › Sign In / Providers.'
      : `Couldn't sign in: ${res.error.message}`,
  );
}

/** Seconds to wait before each attempt: quick at first, then once a minute. */
export const retryDelay = (attempt: number) => Math.min(60_000, 3000 * 2 ** attempt);
