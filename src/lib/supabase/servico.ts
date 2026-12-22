import 'server-only'
import { createClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { getSupabaseEnv } from './env'

/**
 * Cliente com a service_role (ignora o RLS) — SOMENTE para tarefas do servidor sem usuário logado
 * (ex.: /api/cron/lembretes). Nunca importe em componentes do navegador.
 * Retorna null se SUPABASE_SERVICE_ROLE_KEY não estiver configurada.
 */
export function createServiceClient() {
  const chave = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!chave) return null
  const { url } = getSupabaseEnv()
  return createClient<Database>(url, chave, { auth: { persistSession: false, autoRefreshToken: false } })
}
