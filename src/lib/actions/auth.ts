'use server'

import { redirect } from 'next/navigation'
import type { AuthError } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'
import { getSiteUrl } from '@/lib/supabase/env'
import { caminhoSeguro, carregarPerfil, rotaInicialPorRole } from '@/lib/auth'
import {
  cadastroSchema,
  conviteCadastroSchema,
  conviteTokenSchema,
  errosDoZod,
  loginSchema,
  type FormState,
} from '@/lib/validation/auth'

function mensagemAuth(error: AuthError): string {
  switch (error.code) {
    case 'invalid_credentials':
      return 'E-mail ou senha incorretos.'
    case 'email_not_confirmed':
      return 'Confirme seu e-mail pelo link que enviamos antes de entrar.'
    case 'user_already_exists':
    case 'email_exists':
      return 'Este e-mail já está cadastrado. Faça login.'
    case 'weak_password':
      return 'Senha muito fraca. Use letras, números e pelo menos 8 caracteres.'
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return 'Muitas tentativas. Aguarde alguns minutos e tente novamente.'
    case 'signup_disabled':
      return 'Novos cadastros estão temporariamente desativados.'
    default:
      return 'Não foi possível concluir. Tente novamente.'
  }
}

function valoresSemSenha(formData: FormData) {
  const valores: Record<string, string> = {}
  formData.forEach((v, k) => {
    if (typeof v === 'string' && !k.includes('senha') && !k.startsWith('$')) valores[k] = v
  })
  return valores
}

/** Mensagens levantadas pelas nossas funções SQL (raise exception) são seguras para exibir. */
function mensagemRpc(error: { code?: string; message: string }) {
  return ['P0001', 'P0002', '42501'].includes(error.code ?? '')
    ? error.message
    : 'Não foi possível concluir. Tente novamente.'
}

type SupabaseServer = Awaited<ReturnType<typeof createClient>>

const MENSAGEM_PERFIL_INDISPONIVEL =
  'Não foi possível carregar seu perfil agora. Tente novamente em instantes.'

/**
 * Resolve o perfil e devolve a rota de destino, ou uma mensagem de erro.
 * Em caso de erro a sessão é encerrada para o usuário poder tentar de novo pelo login.
 */
async function destinoAposLogin(
  supabase: SupabaseServer,
  userId: string,
  next?: string | null,
): Promise<{ destino: string } | { erro: string }> {
  const resultado = await carregarPerfil(supabase, userId)

  if (resultado.status === 'inativo') return { destino: '/auth/sair?erro=perfil' }
  if (resultado.status !== 'ok') {
    await supabase.auth.signOut()
    return { erro: MENSAGEM_PERFIL_INDISPONIVEL }
  }

  const inicial = rotaInicialPorRole(resultado.profile.role)
  const seguro = caminhoSeguro(next)
  return { destino: seguro && seguro.startsWith(inicial) ? seguro : inicial }
}

export async function loginAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = loginSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) {
    return { erros: errosDoZod(parsed.error), valores: valoresSemSenha(formData) }
  }

  const supabase = await createClient()
  const { data: login, error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.senha,
  })
  if (error || !login.user) {
    return {
      mensagem: error ? mensagemAuth(error) : 'Não foi possível entrar. Tente novamente.',
      valores: valoresSemSenha(formData),
    }
  }

  // Login vindo de um convite ("já tenho conta"): vincula o perfil da caderneta.
  const convite = conviteTokenSchema.safeParse(formData.get('convite'))
  if (convite.success) {
    const { error: erroConvite } = await supabase.rpc('aceitar_convite', { p_token: convite.data })
    if (erroConvite) {
      // Código curto na URL (nunca texto livre, para não permitir mensagens forjadas via link)
      const codigo = erroConvite.code === 'P0001' ? 'historico' : 'falha'
      redirect(`/convite/${encodeURIComponent(convite.data)}?erro=${codigo}`)
    }
  }

  const resultado = await destinoAposLogin(supabase, login.user.id, parsed.data.next)
  if ('erro' in resultado) return { mensagem: resultado.erro, valores: valoresSemSenha(formData) }
  redirect(resultado.destino)
}

export async function cadastroAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = cadastroSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) {
    return { erros: errosDoZod(parsed.error), valores: valoresSemSenha(formData) }
  }

  const { nome_completo, telefone, email, senha } = parsed.data
  const supabase = await createClient()
  const { data, error } = await supabase.auth.signUp({
    email,
    password: senha,
    options: {
      data: { nome_completo, telefone },
      emailRedirectTo: `${getSiteUrl()}/auth/callback`,
    },
  })
  if (error) {
    return { mensagem: mensagemAuth(error), valores: valoresSemSenha(formData) }
  }

  if (data.session) redirect('/app')

  return {
    ok: true,
    mensagem: `Enviamos um link de confirmação para ${email}. Abra-o para ativar sua conta.`,
  }
}

export async function conviteCadastroAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = conviteCadastroSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) {
    return { erros: errosDoZod(parsed.error), valores: valoresSemSenha(formData) }
  }

  const { token, email, senha } = parsed.data
  const supabase = await createClient()

  const { data: convite } = await supabase.rpc('consultar_convite', { p_token: token })
  if (!convite?.length) {
    return { mensagem: 'Este convite é inválido ou já foi utilizado.' }
  }

  // O trigger handle_new_user usa o invite_token para vincular o perfil pré-cadastrado.
  const { data, error } = await supabase.auth.signUp({
    email,
    password: senha,
    options: {
      data: { invite_token: token },
      emailRedirectTo: `${getSiteUrl()}/auth/callback`,
    },
  })
  if (error) {
    return { mensagem: mensagemAuth(error), valores: valoresSemSenha(formData) }
  }

  if (data.session) redirect('/app')

  return {
    ok: true,
    mensagem: `Quase lá! Enviamos um link de confirmação para ${email}. Seus pacotes já estarão na conta.`,
  }
}

/** Usuário já logado vincula a conta atual ao perfil do convite. */
export async function aceitarConviteAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const token = conviteTokenSchema.safeParse(formData.get('token'))
  if (!token.success) return { mensagem: 'Convite inválido.' }

  const supabase = await createClient()
  const { error } = await supabase.rpc('aceitar_convite', { p_token: token.data })
  if (error) return { mensagem: mensagemRpc(error) }

  const { data: claims } = await supabase.auth.getClaims()
  const userId = claims?.claims?.sub
  if (!userId) redirect('/login')

  const resultado = await destinoAposLogin(supabase, userId)
  if ('erro' in resultado) return { mensagem: resultado.erro }
  redirect(resultado.destino)
}
