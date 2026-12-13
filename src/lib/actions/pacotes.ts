'use server'

import { redirect } from 'next/navigation'
import { refresh } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { mensagemRpc } from '@/lib/erros'
import { errosDoZod, type FormState } from '@/lib/validation/auth'
import {
  alternarModeloSchema,
  baixaSchema,
  estornoSchema,
  modeloSchema,
  paramsVenda,
  preCadastroSchema,
  vendaSchema,
  vendaSemClienteSchema,
} from '@/lib/validation/pacotes'

// Autorização: as RPCs (security definer) checam is_staff() e o RLS protege as
// escritas diretas. A validação de formato acontece aqui, com Zod.

export type ResultadoAcao = { ok: true; id: string } | { ok: false; mensagem: string }

export type PreCadastroState = FormState & { clienteExistenteId?: string }

function dadosDoForm(formData: FormData) {
  const dados: Record<string, string> = {}
  formData.forEach((v, k) => {
    if (typeof v === 'string' && !k.startsWith('$')) dados[k] = v
  })
  return dados
}

// --- Modelos ----------------------------------------------------------------------

export async function salvarModeloAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = modeloSchema.safeParse(dadosDoForm(formData))
  if (!parsed.success) return { erros: errosDoZod(parsed.error), mensagem: 'Revise os campos destacados.' }

  const d = parsed.data
  const supabase = await createClient()
  const { error } = await supabase.rpc('salvar_modelo_pacote', {
    p_id: d.id ?? null,
    p_nome: d.nome,
    p_descricao: d.descricao ?? null,
    p_preco_centavos: d.preco,
    p_validade_dias: d.com_prazo ? (d.validade_dias ?? null) : null,
    p_itens: d.itens,
  })
  if (error) return { mensagem: mensagemRpc(error, 'salvar_modelo_pacote') }

  redirect(`/admin/pacotes?salvo=${d.id ? 'editado' : 'novo'}`)
}

export async function alternarModeloAction(input: { id: string; ativo: boolean }): Promise<ResultadoAcao> {
  const parsed = alternarModeloSchema.safeParse(input)
  if (!parsed.success) return { ok: false, mensagem: 'Dados inválidos.' }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('package_templates')
    .update({ ativo: parsed.data.ativo })
    .eq('id', parsed.data.id)
    .select('id')
    .maybeSingle()
  if (error) return { ok: false, mensagem: mensagemRpc(error, 'alternar_modelo') }
  if (!data) return { ok: false, mensagem: 'Modelo não encontrado.' }

  refresh()
  return { ok: true, id: data.id }
}

// --- Venda / renovação --------------------------------------------------------------

export async function venderPacoteAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = vendaSchema.safeParse(dadosDoForm(formData))
  if (!parsed.success) return { erros: errosDoZod(parsed.error), mensagem: 'Revise os campos destacados.' }

  const supabase = await createClient()
  const { data: pacoteId, error } = await supabase.rpc('vender_pacote', paramsVenda(parsed.data.client_id, parsed.data))
  if (error) return { mensagem: mensagemRpc(error, 'vender_pacote') }

  // vender_pacote abate automaticamente os horários futuros avulsos que cabem no pacote novo
  const { count, error: erroContagem } = await supabase
    .from('appointments')
    .select('id', { count: 'exact', head: true })
    .eq('client_package_id', pacoteId)
    .eq('status', 'agendado')
  if (erroContagem) console.error('[vender_pacote] contagem de abatidos', { code: erroContagem.code, message: erroContagem.message })

  const q = new URLSearchParams({ aviso: 'pacote', ...(count ? { abatidos: String(count) } : {}) })
  redirect(`/admin/clientes/${parsed.data.client_id}?${q}`)
}

// --- Pré-cadastro (caderneta) --------------------------------------------------------

export async function preCadastrarClienteAction(
  _prev: PreCadastroState,
  formData: FormData,
): Promise<PreCadastroState> {
  const dados = dadosDoForm(formData)
  const cliente = preCadastroSchema.safeParse(dados)
  // Valida a venda ANTES de gravar qualquer coisa (e junto com o cliente, para mostrar todos os erros de uma vez)
  const venda = dados.ativar_pacote === '1' ? vendaSemClienteSchema.safeParse(dados) : null

  if (!cliente.success || (venda && !venda.success)) {
    return {
      erros: {
        ...(cliente.success ? {} : errosDoZod(cliente.error)),
        ...(venda && !venda.success ? errosDoZod(venda.error) : {}),
      },
      mensagem: 'Revise os campos destacados.',
    }
  }

  const supabase = await createClient()
  const { nome_completo, telefone } = cliente.data

  const { data: existente, error: erroBusca } = await supabase
    .from('profiles')
    .select('id, nome_completo')
    .eq('telefone', telefone)
    .limit(1)
    .maybeSingle()
  if (erroBusca) return { mensagem: mensagemRpc(erroBusca, 'pre_cadastro_busca') }
  if (existente) {
    return {
      mensagem: `Este telefone já está cadastrado para ${existente.nome_completo}.`,
      clienteExistenteId: existente.id,
    }
  }

  const { data: novo, error: erroInsert } = await supabase
    .from('profiles')
    .insert({ nome_completo, telefone, role: 'client' })
    .select('id')
    .single()
  if (erroInsert) return { mensagem: mensagemRpc(erroInsert, 'pre_cadastro_insert') }

  if (venda?.success) {
    const { error } = await supabase.rpc('vender_pacote', paramsVenda(novo.id, venda.data))
    if (error) {
      // Cliente já foi criado: leva ao perfil para ativar o pacote de lá, sem duplicar o cadastro.
      mensagemRpc(error, 'pre_cadastro_venda')
      redirect(`/admin/clientes/${novo.id}?aviso=venda-falhou`)
    }
  }

  redirect(`/admin/clientes/${novo.id}?aviso=${venda?.success ? 'cadastro-pacote' : 'cadastro'}`)
}

// --- Baixa rápida e estorno ----------------------------------------------------------

export async function registrarAtendimentoAction(input: {
  client_package_id: string
  service_id: string
  request_id: string
}): Promise<ResultadoAcao> {
  const parsed = baixaSchema.safeParse(input)
  if (!parsed.success) return { ok: false, mensagem: 'Dados inválidos.' }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('registrar_atendimento', {
    p_client_package_id: parsed.data.client_package_id,
    p_service_id: parsed.data.service_id,
    p_request_id: parsed.data.request_id,
  })
  if (error) return { ok: false, mensagem: mensagemRpc(error, 'registrar_atendimento') }

  refresh()
  return { ok: true, id: data }
}

export async function estornarAction(input: { log_id: string; motivo: string }): Promise<ResultadoAcao> {
  const parsed = estornoSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, mensagem: parsed.error.issues[0]?.message ?? 'Dados inválidos.' }
  }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('estornar_lancamento', {
    p_log_id: parsed.data.log_id,
    p_motivo: parsed.data.motivo,
  })
  if (error) return { ok: false, mensagem: mensagemRpc(error, 'estornar_lancamento') }

  refresh()
  return { ok: true, id: data }
}
