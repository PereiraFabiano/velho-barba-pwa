import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import type { Database } from '@/types/database'
import { getSupabaseEnv } from './env'
import { OPCOES_COOKIE_SESSAO, opcoesPersistentes } from './cookies'

const ROTAS_PROTEGIDAS = ['/app', '/admin']
const ROTAS_DE_AUTH = ['/login', '/cadastro']

function comecaCom(pathname: string, prefixos: string[]) {
  return prefixos.some((p) => pathname === p || pathname.startsWith(`${p}/`))
}

/**
 * Renova a sessão do Supabase (cookies) e barra acesso anônimo às áreas logadas.
 * A checagem de role (cliente x equipe) fica nos layouts de /app e /admin.
 */
export async function updateSession(request: NextRequest) {
  const { url, key } = getSupabaseEnv()
  let response = NextResponse.next({ request })

  const supabase = createServerClient<Database>(url, key, {
    cookieOptions: OPCOES_COOKIE_SESSAO,
    cookies: {
      getAll() {
        return request.cookies.getAll()
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
        response = NextResponse.next({ request })
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, opcoesPersistentes(options)))
        Object.entries(headers ?? {}).forEach(([nome, valor]) => response.headers.set(nome, valor))
      },
    },
  })

  // Não coloque código entre a criação do client e getClaims(): é o que renova o token.
  const { data } = await supabase.auth.getClaims()
  const logado = Boolean(data?.claims?.sub)
  const { pathname } = request.nextUrl

  const redirecionar = (destino: string, params?: Record<string, string>) => {
    const alvo = request.nextUrl.clone()
    alvo.pathname = destino
    alvo.search = new URLSearchParams(params).toString()
    const redirect = NextResponse.redirect(alvo)
    // Preserva cookies de sessão renovados no redirect
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c))
    return redirect
  }

  if (!logado && comecaCom(pathname, ROTAS_PROTEGIDAS)) {
    return redirecionar('/login', { next: pathname })
  }

  if (!logado && pathname === '/') {
    return redirecionar('/login')
  }

  if (logado && comecaCom(pathname, ROTAS_DE_AUTH)) {
    // "/" decide o destino pelo role (ver src/app/page.tsx)
    return redirecionar('/')
  }

  return response
}
