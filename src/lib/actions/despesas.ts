'use server'

import { createClient } from '@/lib/supabase/server'
import { mensagemRpc } from '@/lib/erros'
import { despesaIdSchema, despesaSchema, type DespesaInput } from '@/lib/validation/despesas'

// Despesas: escrita direta em expenses, protegida pelo RLS (só admin — policy expenses_admin).
// A tela do Financeiro lê pelo navegador e atualiza com recarregarAtivas() depois de gravar.

export type ResultadoDespesa = { ok: true } | { ok: false; mensagem: string }

const SO_ADMIN = 'Somente o administrador lança despesas.'

function falha(error: { code?: string; message: string }, contexto: string): ResultadoDespesa {
  if (error.code === '42501') return { ok: false, mensagem: SO_ADMIN }
  // Tabela ainda não criada no banco (patch de 21/12 não aplicado)
  if (error.code === '42P01' || error.code === 'PGRST205') {
    return { ok: false, mensagem: 'As despesas ainda não foram ativadas no banco. Avise o responsável pelo sistema.' }
  }
  return { ok: false, mensagem: mensagemRpc(error, contexto) }
}

export async function salvarDespesaAction(input: DespesaInput): Promise<ResultadoDespesa> {
  const parsed = despesaSchema.safeParse(input)
  if (!parsed.success) return { ok: false, mensagem: parsed.error.issues[0]?.message ?? 'Dados inválidos.' }

  const d = parsed.data
  const linha = {
    description: d.descricao,
    category: d.categoria,
    amount: d.valor,
    expense_date: d.data,
    payment_method: d.forma_pagamento,
    barber_id: d.barber_id,
  }
  const supabase = await createClient()
  const { data, error } = d.id
    ? await supabase.from('expenses').update(linha).eq('id', d.id).select('id').maybeSingle()
    : await supabase.from('expenses').insert(linha).select('id').maybeSingle()
  if (error) return falha(error, 'salvar_despesa')
  // RLS filtra o update em silêncio: nenhuma linha = sem permissão (ou despesa já excluída)
  if (!data) return { ok: false, mensagem: 'Despesa não encontrada ou sem permissão.' }
  return { ok: true }
}

export async function excluirDespesaAction(input: { id: string }): Promise<ResultadoDespesa> {
  const parsed = despesaIdSchema.safeParse(input)
  if (!parsed.success) return { ok: false, mensagem: 'Dados inválidos.' }

  const supabase = await createClient()
  const { data, error } = await supabase.from('expenses').delete().eq('id', parsed.data.id).select('id')
  if (error) return falha(error, 'excluir_despesa')
  if (!data?.length) return { ok: false, mensagem: 'Despesa não encontrada (talvez já tenha sido excluída).' }
  return { ok: true }
}
