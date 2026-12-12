import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'

const ERROS_PERMITIDOS = new Set(['perfil'])

async function sair(request: NextRequest) {
  const supabase = await createClient()
  await supabase.auth.signOut()

  const erro = request.nextUrl.searchParams.get('erro')
  const destino = new URL('/login', request.nextUrl.origin)
  if (erro && ERROS_PERMITIDOS.has(erro)) destino.searchParams.set('erro', erro)

  // 303: após POST, o navegador segue com GET
  return NextResponse.redirect(destino, { status: 303 })
}

// POST: botão "Sair". GET: usado pelos layouts quando o perfil está inativo/ausente.
export const POST = sair
export const GET = sair
