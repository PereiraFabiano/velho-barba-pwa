import 'server-only'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import type { Database } from '@/types/database'
import { getSupabaseEnv } from './env'
import { OPCOES_COOKIE_SESSAO, opcoesPersistentes } from './cookies'

/**
 * Cliente Supabase para Server Components, Server Actions e Route Handlers.
 * Crie um novo por requisição — nunca compartilhe entre requisições.
 */
export async function createClient() {
  const { url, key } = getSupabaseEnv()
  const cookieStore = await cookies()

  return createServerClient<Database>(url, key, {
    cookieOptions: OPCOES_COOKIE_SESSAO,
    cookies: {
      getAll() {
        return cookieStore.getAll()
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, opcoesPersistentes(options)))
        } catch {
          // Chamado a partir de um Server Component (cookies somente leitura).
          // Sem problema: o proxy.ts renova a sessão a cada requisição.
        }
      },
    },
  })
}
