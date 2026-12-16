'use server'

import { redirect } from 'next/navigation'
import { refresh } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { exigirPerfil } from '@/lib/auth'
import { mensagemRpc } from '@/lib/erros'
import { errosDoZod, type FormState } from '@/lib/validation/auth'
import { alternarServicoSchema, removerServicoSchema, servicoSchema } from '@/lib/validation/servicos'

// Escrita em services: só admin (policy services_admin_write). A checagem aqui é só para dar
// uma mensagem clara; o RLS é quem garante. Exclusão/desativação passa pela RPC remover_servico.

export type ResultadoServico = { ok: true; mensagem: string } | { ok: false; mensagem: string }

const SO_ADMIN = 'Somente o administrador altera serviços.'

function dadosDoForm(formData: FormData) {
  const dados: Record<string, string> = {}
  formData.forEach((v, k) => {
    if (typeof v === 'string' && !k.startsWith('$')) dados[k] = v
  })
  return dados
}

function mensagemServico(error: { code?: string; message: string }, contexto: string) {
  if (error.code === '23505') return 'Já existe um serviço com esse nome.'
  if (error.code === '42501') return SO_ADMIN
  return mensagemRpc(error, contexto)
}

export async function salvarServicoAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = servicoSchema.safeParse(dadosDoForm(formData))
  if (!parsed.success) return { erros: errosDoZod(parsed.error), mensagem: 'Revise os campos destacados.' }

  const perfil = await exigirPerfil()
  if (perfil.role !== 'admin') return { mensagem: SO_ADMIN }

  const d = parsed.data
  const linha = { nome: d.nome, preco_avulso_centavos: d.preco, duracao_minutos: d.duracao_minutos, ativo: d.ativo }
  const supabase = await createClient()
  const { data, error } = d.id
    ? await supabase.from('services').update(linha).eq('id', d.id).select('id').maybeSingle()
    : await supabase.from('services').insert(linha).select('id').maybeSingle()
  if (error) return { mensagem: mensagemServico(error, 'salvar_servico') }
  if (!data) return { mensagem: 'Serviço não encontrado ou sem permissão.' }

  redirect(`/admin/servicos?salvo=${d.id ? 'editado' : 'novo'}`)
}

export async function alternarServicoAction(input: { id: string; ativo: boolean }): Promise<ResultadoServico> {
  const parsed = alternarServicoSchema.safeParse(input)
  if (!parsed.success) return { ok: false, mensagem: 'Dados inválidos.' }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('services')
    .update({ ativo: parsed.data.ativo })
    .eq('id', parsed.data.id)
    .select('id')
    .maybeSingle()
  if (error) return { ok: false, mensagem: mensagemServico(error, 'alternar_servico') }
  // RLS filtra em silêncio: nenhuma linha = barbeiro tentando alterar
  if (!data) return { ok: false, mensagem: SO_ADMIN }

  refresh()
  return { ok: true, mensagem: parsed.data.ativo ? 'Serviço ativado.' : 'Serviço desativado.' }
}

/** Exclui se nunca foi usado; senão desativa preservando o histórico (decisão da RPC remover_servico). */
export async function removerServicoAction(input: { id: string }): Promise<ResultadoServico> {
  const parsed = removerServicoSchema.safeParse(input)
  if (!parsed.success) return { ok: false, mensagem: 'Dados inválidos.' }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('remover_servico', { p_service_id: parsed.data.id })
  if (error) return { ok: false, mensagem: mensagemServico(error, 'remover_servico') }

  redirect(`/admin/servicos?salvo=${data === 'excluido' ? 'excluido' : 'desativado'}`)
}
