'use server'

import { redirect } from 'next/navigation'
import { refresh, revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { exigirPerfil, isStaff } from '@/lib/auth'
import { instanteSP } from '@/lib/agenda'
import { mensagemRpc } from '@/lib/erros'
import { dataSP, hojeSP, somarDias } from '@/lib/format'
import { errosDoZod, type FormState } from '@/lib/validation/auth'
import {
  agendamentoIdSchema,
  agendarSchema,
  concluirAvulsoSchema,
  bloqueioRapidoSchema,
  bloqueioSchema,
  desbloquearDiaSchema,
  expedienteSchema,
  finalizarSchema,
} from '@/lib/validation/agenda'

// Autorização: as RPCs (security definer) validam dono, saldo, validade e horário;
// expediente e bloqueios são escritos direto, protegidos pelo RLS. Aqui só o formato (Zod).

export type ResultadoAcao = { ok: true } | { ok: false; mensagem: string }

function dadosDoForm(formData: FormData) {
  const dados: Record<string, string> = {}
  formData.forEach((v, k) => {
    if (typeof v === 'string' && !k.startsWith('$')) dados[k] = v
  })
  return dados
}

// --- Agendar (cliente e equipe) -------------------------------------------------

export async function agendarAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = agendarSchema.safeParse(dadosDoForm(formData))
  if (!parsed.success) return { erros: errosDoZod(parsed.error), mensagem: 'Revise os dados do agendamento.' }

  const perfil = await exigirPerfil()
  const equipe = isStaff(perfil.role)
  const d = parsed.data

  const supabase = await createClient()
  const { error } = await supabase.rpc('agendar_horario', {
    p_service_id: d.service_id,
    p_inicio: d.inicio,
    p_barber_id: d.barber_id ?? null,
    p_modo: d.modo,
    p_client_id: equipe ? (d.client_id ?? null) : null,
    p_observacao: equipe ? (d.observacao ?? null) : null,
    // Valor combinado (desconto) só vale para avulso marcado pela equipe; o banco recusa do cliente
    p_valor_centavos: equipe && d.modo === 'avulso' ? (d.valor ?? null) : null,
  })
  if (error) return { mensagem: mensagemRpc(error, 'agendar_horario') }

  if (equipe) redirect(`/admin/agenda?data=${dataSP(d.inicio)}&barbeiro=todos&aviso=agendado`)
  // Limpa o cache do roteador: o assistente (/app/agendar) guarda créditos por até 60 s ('use cache: private')
  revalidatePath('/app', 'layout')
  redirect('/app?aviso=agendado')
}

export async function cancelarAgendamentoAction(input: { id: string }): Promise<ResultadoAcao> {
  const parsed = agendamentoIdSchema.safeParse(input)
  if (!parsed.success) return { ok: false, mensagem: 'Dados inválidos.' }

  const supabase = await createClient()
  const { error } = await supabase.rpc('cancelar_agendamento', { p_appointment_id: parsed.data.id })
  if (error) return { ok: false, mensagem: mensagemRpc(error, 'cancelar_agendamento') }

  // O crédito voltou: o assistente do cliente (/app/agendar, cache do roteador) precisa ver o saldo novo
  revalidatePath('/app', 'layout')
  refresh()
  return { ok: true }
}

export async function finalizarAgendamentoAction(input: {
  id: string
  status: 'concluido' | 'nao_compareceu'
}): Promise<ResultadoAcao> {
  const parsed = finalizarSchema.safeParse(input)
  if (!parsed.success) return { ok: false, mensagem: 'Dados inválidos.' }

  const supabase = await createClient()
  const { error } = await supabase.rpc('finalizar_agendamento', {
    p_appointment_id: parsed.data.id,
    p_status: parsed.data.status,
  })
  if (error) return { ok: false, mensagem: mensagemRpc(error, 'finalizar_agendamento') }

  refresh()
  return { ok: true }
}

/** Conclui um AVULSO: pago na hora (entra no caixa) ou lançado na caderneta do cliente (pagar depois). */
export async function concluirAvulsoAction(input: {
  id: string
  valor: string
  forma_pagamento: string
}): Promise<ResultadoAcao> {
  const parsed = concluirAvulsoSchema.safeParse(input)
  if (!parsed.success) return { ok: false, mensagem: parsed.error.issues[0]?.message ?? 'Dados inválidos.' }

  const supabase = await createClient()
  const { error } = await supabase.rpc('finalizar_agendamento', {
    p_appointment_id: parsed.data.id,
    p_status: 'concluido',
    p_valor_cobrado_centavos: parsed.data.valor,
    ...(parsed.data.forma_pagamento === 'caderneta'
      ? { p_na_caderneta: true }
      : { p_forma_pagamento: parsed.data.forma_pagamento }),
  })
  if (error) return { ok: false, mensagem: mensagemRpc(error, 'concluir_avulso') }

  refresh()
  return { ok: true }
}

// --- Expediente ------------------------------------------------------------------

export async function salvarExpedienteAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = expedienteSchema.safeParse(dadosDoForm(formData))
  if (!parsed.success) {
    return { mensagem: parsed.error.issues[0]?.message ?? 'Revise os horários.' }
  }

  const { barber_id, dias } = parsed.data
  const linhas = dias.map((d) => ({
    barber_id,
    dia_semana: d.dia_semana,
    ativo: d.ativo,
    hora_abertura: d.abertura,
    hora_fechamento: d.fechamento,
    almoco_inicio: d.almoco ? d.almoco_inicio : null,
    almoco_fim: d.almoco ? d.almoco_fim : null,
  }))
  // Dias desativados guardam os horários digitados, mas podem estar incoerentes: normaliza
  for (const l of linhas) {
    if (!l.ativo && l.hora_fechamento <= l.hora_abertura) {
      l.hora_abertura = '09:00'
      l.hora_fechamento = '19:00'
      l.almoco_inicio = null
      l.almoco_fim = null
    }
  }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('barber_hours')
    .upsert(linhas, { onConflict: 'barber_id,dia_semana' })
    .select('id')
  if (error) {
    if (error.code === '42501') return { mensagem: 'Você só pode alterar o seu próprio expediente.' }
    return { mensagem: mensagemRpc(error, 'salvar_expediente') }
  }
  // RLS filtra em silêncio: nenhuma linha gravada = sem permissão para este barbeiro
  if (!data?.length) return { mensagem: 'Você só pode alterar o seu próprio expediente.' }

  refresh()
  return { ok: true, mensagem: 'Expediente salvo.' }
}

// --- Folgas e bloqueios ----------------------------------------------------------

export async function criarBloqueioAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = bloqueioSchema.safeParse(dadosDoForm(formData))
  if (!parsed.success) return { erros: errosDoZod(parsed.error), mensagem: 'Revise os campos destacados.' }

  const perfil = await exigirPerfil()
  const d = parsed.data
  const [inicio, fim] = d.dia_inteiro
    ? [instanteSP(d.data_inicio), instanteSP(somarDias(d.data_fim ?? d.data_inicio, 1))]
    : [instanteSP(d.data_inicio, d.hora_inicio), instanteSP(d.data_inicio, d.hora_fim)]

  const erro = await inserirBloqueio(perfil, { barber_id: d.barber_id ?? null, inicio, fim, motivo: d.motivo })
  if (erro) return { mensagem: erro }

  refresh()
  return { ok: true, mensagem: 'Bloqueio criado. Agendamentos já marcados nesse período continuam valendo.' }
}

/** Grava em schedule_blocks (a mesma tabela de "Expediente e folgas"). Devolve a mensagem de erro ou null. */
async function inserirBloqueio(
  perfil: { id: string; role: string },
  b: { barber_id: string | null; inicio: string; fim: string; motivo: string },
): Promise<string | null> {
  if (!b.barber_id && perfil.role !== 'admin') return 'Só o administrador pode bloquear a agenda da barbearia inteira.'
  const supabase = await createClient()
  const { error } = await supabase.from('schedule_blocks').insert({ ...b, criado_por: perfil.id })
  if (!error) return null
  if (error.code === '42501') return 'Você só pode bloquear a sua própria agenda.'
  return mensagemRpc(error, 'criar_bloqueio')
}

/** Bloqueio direto da grade da agenda: dia inteiro ou um horário. Permissões: RLS (admin tudo, barbeiro a própria). */
export async function bloquearRapidoAction(input: {
  barber_id: string | null
  data: string
  hora_inicio?: string
  hora_fim?: string
  motivo?: string
}): Promise<ResultadoAcao> {
  const parsed = bloqueioRapidoSchema.safeParse(input)
  if (!parsed.success) return { ok: false, mensagem: parsed.error.issues[0]?.message ?? 'Dados inválidos.' }
  const d = parsed.data
  if (d.data < hojeSP()) return { ok: false, mensagem: 'Não dá para bloquear um dia que já passou.' }

  const perfil = await exigirPerfil()
  const diaInteiro = !d.hora_inicio
  const padrao = !diaInteiro ? 'Horário bloqueado' : d.barber_id ? 'Folga' : 'Barbearia fechada'
  const erro = await inserirBloqueio(perfil, {
    barber_id: d.barber_id,
    inicio: diaInteiro ? instanteSP(d.data) : instanteSP(d.data, d.hora_inicio),
    fim: diaInteiro ? instanteSP(somarDias(d.data, 1)) : instanteSP(d.data, d.hora_fim),
    motivo: d.motivo && d.motivo.length >= 2 ? d.motivo : padrao,
  })
  if (erro) return { ok: false, mensagem: erro }

  refresh()
  return { ok: true }
}

export async function removerBloqueioAction(input: { id: string }): Promise<ResultadoAcao> {
  const parsed = agendamentoIdSchema.safeParse(input)
  if (!parsed.success) return { ok: false, mensagem: 'Dados inválidos.' }

  const supabase = await createClient()
  const { data, error } = await supabase.from('schedule_blocks').delete().eq('id', parsed.data.id).select('id')
  if (error) return { ok: false, mensagem: mensagemRpc(error, 'remover_bloqueio') }
  if (!data?.length) return { ok: false, mensagem: 'Bloqueio não encontrado ou sem permissão.' }

  refresh()
  return { ok: true }
}

/** Libera um dia bloqueado (feriado/folga) direto da agenda. Permissões checadas na RPC desbloquear_dia. */
export async function desbloquearDiaAction(input: {
  id: string
  data: string
  barber_id?: string | null
}): Promise<ResultadoAcao> {
  const parsed = desbloquearDiaSchema.safeParse(input)
  if (!parsed.success) return { ok: false, mensagem: 'Dados inválidos.' }

  const supabase = await createClient()
  const { error } = await supabase.rpc('desbloquear_dia', {
    p_block_id: parsed.data.id,
    p_data: parsed.data.data,
    p_barber_id: parsed.data.barber_id ?? null,
  })
  if (error) return { ok: false, mensagem: mensagemRpc(error, 'desbloquear_dia') }

  refresh()
  return { ok: true }
}
