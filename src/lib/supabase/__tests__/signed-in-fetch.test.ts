import { describe, expect, it, vi } from 'vitest';
import { refuseSignedOutReads } from '../signed-in-fetch';

const KEY = 'public-key';
const REST = 'https://x.supabase.co/rest/v1/games';

function setup() {
  const base = vi.fn<typeof fetch>(async () => new Response('[]'));
  return { base, guarded: refuseSignedOutReads(KEY, base) };
}

describe('refuseSignedOutReads', () => {
  it('refuses a database call carrying the public key or nothing', async () => {
    const { base, guarded } = setup();
    expect((await guarded(REST, { headers: { Authorization: `Bearer ${KEY}` } })).status).toBe(401);
    expect((await guarded(REST)).status).toBe(401);
    expect(base).not.toHaveBeenCalled();
  });

  it('lets a signed-in call and every sign-in call through', async () => {
    const { base, guarded } = setup();
    await guarded(REST, { headers: { Authorization: 'Bearer player-token' } });
    await guarded('https://x.supabase.co/auth/v1/token', { headers: { Authorization: `Bearer ${KEY}` } });
    expect(base).toHaveBeenCalledTimes(2);
  });
});
