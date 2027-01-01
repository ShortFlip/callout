import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import type { Database } from './types';

/**
 * A Server Component cannot store new cookies, and a refresh token works once.
 * If the server spent it on an expired session, the browser would be left
 * holding a used one and could be signed out. So the server never refreshes: an
 * expired session reads as signed out here, and the browser renews its own.
 */
const fetchWithoutRefresh: typeof fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url.includes('/auth/v1/token')) {
    return Response.json({ code: 'refresh_token_not_found', message: 'The server does not refresh sessions' }, { status: 400 });
  }
  return fetch(input, init);
};

/**
 * Server-side Supabase client.
 * Use this in Server Components, Route Handlers, and Server Actions.
 * Reads/writes auth cookies via next/headers — must be called in a
 * server context (not in 'use client' files or Edge Functions).
 */
export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      global: { fetch: fetchWithoutRefresh },
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            );
          } catch {
            // setAll called from a Server Component — cookies can't be
            // mutated there. No middleware refreshes the session, so the
            // browser client does it.
          }
        },
      },
    },
  );
}
