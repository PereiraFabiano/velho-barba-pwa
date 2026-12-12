import 'server-only'
import { cache } from 'react'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import type { Profile, UserRole } from '@/types/database'

type SupabaseServer = Awaited<ReturnType<typeof createClient>>

export function isStaff(role: UserRole) {
  return role === 'barber' || role === 'admin'
}

export function rotaInicialPorRole(role: UserRole) {
  return isStaff(role) ? '/admin' : '/app'
}

/** Garante que `next` é um caminho interno (evita open redirect). */
export function caminhoSeguro(next: unknown): string | null {
  return typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') ? next : null
}

export type ResultadoPerfil =
  | { status: 'anonimo' }
  | { status: 'ok'; userId: string; profile: Profile }
  /** Perfil existe, mas foi desativado pela barbearia. */
  | { status: 'inativo'; userId: string }
  /** Falha técnica ao ler o perfil (permissão, rede...). NÃO é o mesmo que "sem perfil". */
  | { status: 'erro'; userId: string }

/**
 * Lê o perfil do usuário logado. Se ele não existir (ex.: o trigger do Auth falhou),
 * pede ao banco para criá-lo via RPC `garantir_meu_perfil`.
 */
export async function carregarPerfil(supabase: SupabaseServer, userId: string): Promise<ResultadoPerfil> {
  // Sem filtrar por `ativo`: precisamos distinguir "inativo" de "inexistente".
  const { data, error } = await supabase.from('profiles').select('*').eq('auth_user_id', userId).maybeSingle()

  if (error) {
    console.error('[auth] falha ao ler profile', { userId, code: error.code, message: error.message })
    return { status: 'erro', userId }
  }
  if (data) {
    return data.ativo ? { status: 'ok', userId, profile: data } : { status: 'inativo', userId }
  }

  const { data: criado, error: erroRpc } = await supabase.rpc('garantir_meu_perfil')
  if (erroRpc) {
    console.error('[auth] falha ao criar profile ausente', { userId, code: erroRpc.code, message: erroRpc.message })
    return { status: 'erro', userId }
  }
  // A RPC devolve null (ou um registro com campos nulos) quando o perfil está inativo
  if (!criado?.id) return { status: 'inativo', userId }

  console.warn('[auth] profile ausente recriado no login', { userId })
  return { status: 'ok', userId, profile: criado }
}

/** Perfil do usuário da requisição atual (deduplicado por requisição). */
export const getCurrentProfile = cache(async (): Promise<ResultadoPerfil> => {
  const supabase = await createClient()
  const { data: claimsData } = await supabase.auth.getClaims()
  const userId = claimsData?.claims?.sub
  if (!userId) return { status: 'anonimo' }
  return carregarPerfil(supabase, userId)
})

export class ErroPerfilIndisponivel extends Error {
  constructor() {
    super('Não foi possível carregar seu perfil. Tente novamente em instantes.')
    this.name = 'ErroPerfilIndisponivel'
  }
}

/** Resolve o perfil ativo ou redireciona/lança conforme o caso. */
export async function exigirPerfil(): Promise<Profile> {
  const resultado = await getCurrentProfile()
  switch (resultado.status) {
    case 'anonimo':
      redirect('/login')
    case 'inativo':
      redirect('/auth/sair?erro=perfil')
    case 'erro':
      // Não desloga: é falha técnica, não um problema da conta. Cai no error.tsx.
      throw new ErroPerfilIndisponivel()
    case 'ok':
      return resultado.profile
  }
}

/** Exige login + um dos roles; senão redireciona para a área certa. */
export async function requireRole(roles: UserRole[]) {
  const profile = await exigirPerfil()
  if (!roles.includes(profile.role)) redirect(rotaInicialPorRole(profile.role))
  return profile
}
