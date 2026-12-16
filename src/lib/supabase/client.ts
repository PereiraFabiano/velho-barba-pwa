import { createBrowserClient, parseCookieHeader, serializeCookieHeader } from '@supabase/ssr'
import type { Database } from '@/types/database'
import { getSupabaseEnv } from './env'
import { OPCOES_COOKIE_SESSAO, opcoesPersistentes } from './cookies'

/**
 * Cliente Supabase para Client Components (browser).
 * Usa os mesmos cookies de sessão do servidor (1 ano, path /, SameSite=Lax, Secure em produção).
 */
export function createClient() {
  const { url, key } = getSupabaseEnv()
  return createBrowserClient<Database>(url, key, {
    cookieOptions: OPCOES_COOKIE_SESSAO,
    cookies: {
      getAll() {
        return parseCookieHeader(document.cookie).map(({ name, value }) => ({ name, value: value ?? '' }))
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => {
          document.cookie = serializeCookieHeader(name, value, opcoesPersistentes(options))
        })
      },
    },
  })
}
