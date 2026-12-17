'use server'

import { redirect } from 'next/navigation'
import type { AuthError } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'
import { mensagemRpc } from '@/lib/erros'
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
      // Não deveria ocorrer: "Confirm email" fica desligado no Supabase (Authentication → Providers → Email)
      return 'Sua conta ainda não foi liberada. Fale com a barbearia.'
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

/**
 * Cria a conta e já deixa a sessão aberta: o cadastro não pede confirmação de e-mail.
 * Devolve a mensagem de erro, ou null quando o usuário está autenticado.
 */
async function cadastrarEEntrar(
  supabase: SupabaseServer,
  credenciais: { email: string; password: string },
  dados: Record<string, string>,
): Promise<string | null> {
  const { data, error } = await supabase.auth.signUp({ ...credenciais, options: { data: dados } })
  if (error) return mensagemAuth(error)
  if (data.session) return null

  // Conta criada sem sessão (projeto com "Confirm email" ligado): tenta entrar com a senha recém-criada
  const { error: erroLogin } = await supabase.auth.signInWithPassword(credenciais)
  if (!erroLogin) return null
  console.error('[auth] cadastro sem sessão — confira se "Confirm email" está desligado no Supabase', {
    code: erroLogin.code,
    message: erroLogin.message,
  })
  return 'Não foi possível entrar automaticamente. Se este e-mail já tem conta, use "Entrar"; senão, fale com a barbearia.'
}

export async function cadastroAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = cadastroSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) {
    return { erros: errosDoZod(parsed.error), valores: valoresSemSenha(formData) }
  }

  const { nome_completo, telefone, email, senha } = parsed.data
  const supabase = await createClient()
  const erro = await cadastrarEEntrar(supabase, { email, password: senha }, { nome_completo, telefone })
  if (erro) return { mensagem: erro, valores: valoresSemSenha(formData) }
  redirect('/app')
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
  const erro = await cadastrarEEntrar(supabase, { email, password: senha }, { invite_token: token })
  if (erro) return { mensagem: erro, valores: valoresSemSenha(formData) }
  redirect('/app')
}

/** Usuário já logado vincula a conta atual ao perfil do convite. */
export async function aceitarConviteAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const token = conviteTokenSchema.safeParse(formData.get('token'))
  if (!token.success) return { mensagem: 'Convite inválido.' }

  const supabase = await createClient()
  const { error } = await supabase.rpc('aceitar_convite', { p_token: token.data })
  if (error) return { mensagem: mensagemRpc(error, 'convite') }

  const { data: claims } = await supabase.auth.getClaims()
  const userId = claims?.claims?.sub
  if (!userId) redirect('/login')

  const resultado = await destinoAposLogin(supabase, userId)
  if ('erro' in resultado) return { mensagem: resultado.erro }
  redirect(resultado.destino)
}
