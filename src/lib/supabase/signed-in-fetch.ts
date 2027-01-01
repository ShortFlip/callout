/**
 * Fail a database call that carries no login, instead of sending it.
 *
 * Why: when a login cannot be renewed (a laptop waking on bad Wi-Fi),
 * supabase-js quietly sends the public key instead. The friends-only policies
 * answer that with 200 and no rows, and an update "succeeds" on 0 rows. Mid-game
 * that reads as an empty room and a saved win that was never saved. A 401 takes
 * the error and retry paths every caller already has.
 */
export function refuseSignedOutReads(anonKey: string, baseFetch: typeof fetch = (...args) => fetch(...args)): typeof fetch {
  return async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.includes('/rest/v1/')) {
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
      const token = headers.get('authorization')?.replace(/^Bearer\s+/i, '');
      if (!token || token === anonKey) {
        return Response.json(
          { code: 'SIGNED_OUT', message: 'No login on this request', details: null, hint: null },
          { status: 401 },
        );
      }
    }
    return baseFetch(input, init);
  };
}
