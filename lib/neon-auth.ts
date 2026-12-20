import {createNeonAuth} from '@neon/auth/next/server';
import {createAuthServer, extractNeonAuthCookies} from '@neon/auth/server';
import {headers} from 'next/headers';

export function authConfigured() {
  return Boolean(process.env.NEON_AUTH_BASE_URL && process.env.NEON_AUTH_COOKIE_SECRET);
}

export function serverAuth() {
  const baseUrl = process.env.NEON_AUTH_BASE_URL;
  const secret = process.env.NEON_AUTH_COOKIE_SECRET;
  if (!baseUrl || !secret) throw new Error('Account sign-in is unavailable.');
  return createNeonAuth({baseUrl, cookies: {secret, sessionDataTtl: 1}});
}

export async function readAuthSession() {
  const baseUrl = process.env.NEON_AUTH_BASE_URL;
  const cookieSecret = process.env.NEON_AUTH_COOKIE_SECRET;
  if (!baseUrl || !cookieSecret) return null;
  const incoming = await headers();
  // Without a sign-in cookie nobody is signed in, so there is nothing to ask the sign-in service.
  if (!extractNeonAuthCookies(incoming)) return null;
  const auth = createAuthServer({
    baseUrl, cookieSecret,
    context: () => ({
      getCookies: () => extractNeonAuthCookies(incoming),
      // Session reads also run in Server Components. The proxy handles refreshing browser cookies.
      setCookie: () => {},
      getHeader: name => incoming.get(name),
      getOrigin: () => incoming.get('origin') || incoming.get('referer')?.split('/').slice(0, 3).join('/') || '',
      getFramework: () => 'nextjs',
    }),
  });
  const {data, error} = await auth.getSession();
  return error ? null : data?.user ?? null;
}

export async function linkedGitHubId() {
  const {data, error} = await serverAuth().listAccounts();
  const accounts = data?.filter(account => account.providerId === 'github');
  const id = accounts?.length === 1 ? accounts[0]?.accountId : undefined;
  return !error && typeof id === 'string' && /^[1-9][0-9]*$/.test(id) ? id : undefined;
}
