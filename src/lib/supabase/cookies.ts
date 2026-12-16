import type { CookieOptionsWithName } from '@supabase/ssr'

/** Sessão do app dura 1 ano: quem abre o PWA pelo ícone continua logado sem digitar a senha. */
export const DURACAO_SESSAO_SEGUNDOS = 60 * 60 * 24 * 365

/**
 * Opções dos cookies de sessão do Supabase (browser, servidor e proxy).
 * `httpOnly: false` é obrigatório: o client do browser lê a sessão para chamar as RPCs.
 */
export const OPCOES_COOKIE_SESSAO: CookieOptionsWithName = {
  path: '/',
  sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production',
  httpOnly: false,
  maxAge: DURACAO_SESSAO_SEGUNDOS,
}

type OpcoesCookie = { maxAge?: number; expires?: Date } & Record<string, unknown>

/**
 * O @supabase/ssr sempre grava com o maxAge padrão dele (400 dias), ignorando o nosso.
 * Aqui forçamos 1 ano em toda gravação — sem mexer nas remoções (maxAge 0 / expires no passado = logout).
 */
export function opcoesPersistentes<T extends OpcoesCookie>(options: T | undefined): T {
  const base = { ...(options ?? {}) } as T
  const remocao = base.maxAge === 0 || (base.expires instanceof Date && base.expires.getTime() <= Date.now())
  if (remocao) return base
  return {
    ...base,
    path: OPCOES_COOKIE_SESSAO.path,
    sameSite: OPCOES_COOKIE_SESSAO.sameSite,
    secure: OPCOES_COOKIE_SESSAO.secure,
    maxAge: DURACAO_SESSAO_SEGUNDOS,
  }
}
