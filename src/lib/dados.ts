// Consultas compartilhadas: recebem o client Supabase de quem chama — o do servidor (RSC/actions) ou o do
// navegador (telas da equipe, via lib/consultas-equipe.ts). Nos dois casos quem protege os dados é o RLS.

import type { createClient } from '@/lib/supabase/client'
import type { Credito } from '@/components/ui/creditos'
import type { StatusPacote, FormaPagamento } from '@/types/database'

export type Supabase = ReturnType<typeof createClient>
type Resultado<T> = { data: T | null; error: { code?: string; message: string } | null }

export class ErroConsulta extends Error {
  constructor(contexto: string) {
    super(`Não foi possível carregar os dados (${contexto}). Tente novamente.`)
    this.name = 'ErroConsulta'
  }
}

/** Erro de consulta nunca vira "lista vazia": registra e cai no error.tsx. */
export function exigir<T>({ data, error }: Resultado<T>, contexto: string): T {
  if (error) {
    console.error(`[dados] ${contexto}`, { code: error.code, message: error.message })
    throw new ErroConsulta(contexto)
  }
  return data as T
}

export async function servicosAtivos(supabase: Supabase) {
  return exigir(
    await supabase
      .from('services')
      .select('id, nome, duracao_minutos, preco_avulso_centavos')
      .eq('ativo', true)
      .order('nome'),
    'servicos',
  )
}

export async function modelosDePacote(supabase: Supabase, { apenasAtivos }: { apenasAtivos: boolean }) {
  let query = supabase
    .from('package_templates')
    .select(
      'id, nome, descricao, preco_centavos, tem_validade, validade_dias, ativo, package_template_items(service_id, quantidade, services(nome))',
    )
    .order('ativo', { ascending: false })
    .order('nome')
  if (apenasAtivos) query = query.eq('ativo', true)
  const modelos = exigir(await query, 'modelos')
  return modelos.map(({ package_template_items, ...m }) => ({
    ...m,
    itens: package_template_items.map((i) => ({
      service_id: i.service_id,
      quantidade: i.quantidade,
      nome: i.services?.nome ?? 'Serviço',
    })),
  }))
}

export type PacoteCliente = {
  id: string
  nome: string
  status: StatusPacote
  data_pagamento: string
  data_vencimento: string | null
  /** null = quem consulta não pode ver valores (barbeiro) ou não foi pedido. */
  valor_pago_centavos: number | null
  forma_pagamento: FormaPagamento
  creditos: Credito[]
}

/**
 * Pacotes do cliente (todos os ciclos), mais recentes primeiro.
 * `comValores`: busca o valor pago pela RPC valores_pacotes (só o admin ou o próprio cliente recebem;
 * a coluna não é legível direto pela API).
 */
export async function pacotesDoCliente(
  supabase: Supabase,
  clientId: string,
  { comValores = false }: { comValores?: boolean } = {},
): Promise<PacoteCliente[]> {
  const [pacotes, valores] = await Promise.all([
    supabase
      .from('client_packages')
      .select(
        'id, nome_pacote_snapshot, status, data_pagamento, data_vencimento, forma_pagamento, created_at, client_package_credits(service_id, quantidade_total, quantidade_usada, quantidade_reservada, services(nome))',
      )
      .eq('client_id', clientId)
      .order('data_pagamento', { ascending: false })
      .order('created_at', { ascending: false })
      .then((r) => exigir(r, 'pacotes_cliente')),
    comValores
      ? supabase.rpc('valores_pacotes', { p_client_id: clientId }).then((r) => exigir(r, 'valores_pacotes'))
      : Promise.resolve([] as { id: string; valor_pago_centavos: number }[]),
  ])
  const valorPorId = new Map(valores.map((v) => [v.id, v.valor_pago_centavos]))
  return pacotes.map((p) => ({
    id: p.id,
    nome: p.nome_pacote_snapshot,
    status: p.status,
    data_pagamento: p.data_pagamento,
    data_vencimento: p.data_vencimento,
    valor_pago_centavos: valorPorId.get(p.id) ?? null,
    forma_pagamento: p.forma_pagamento,
    creditos: p.client_package_credits
      .map((c) => ({
        service_id: c.service_id,
        nome: c.services?.nome ?? 'Serviço',
        total: c.quantidade_total,
        usada: c.quantidade_usada,
        reservada: c.quantidade_reservada,
      }))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
  }))
}

export async function historicoDoCliente(supabase: Supabase, clientId: string, limite = 100) {
  return exigir(
    await supabase.rpc('historico_servicos', { p_client_id: clientId, p_limite: limite }),
    'historico',
  )
}

/** Itens em aberto da caderneta (conta mensal), do mais antigo para o mais novo — a ordem em que são abatidos. */
export async function cadernetaEmAberto(supabase: Supabase, clientId: string) {
  return exigir(
    await supabase
      .from('tab_entries')
      .select('id, tipo, descricao, quantidade, valor_total_centavos, valor_abatido_centavos, data_hora, appointment_id')
      .eq('client_id', clientId)
      .eq('status', 'em_aberto')
      .order('data_hora')
      .order('created_at')
      .order('id'),
    'caderneta',
  )
}

// --- Agenda -----------------------------------------------------------------------

/** Barbeiros ativos (via RPC: clientes não leem profiles da equipe). */
export async function listarBarbeiros(supabase: Supabase) {
  return exigir(await supabase.rpc('listar_barbeiros'), 'barbeiros')
}

/** Horários livres por (horário, barbeiro). barberId nulo = todos. */
export async function horariosLivres(
  supabase: Supabase,
  { serviceId, de, ate, barberId }: { serviceId: string; de: string; ate: string; barberId?: string | null },
) {
  return exigir(
    await supabase.rpc('horarios_disponiveis', {
      p_service_id: serviceId,
      p_data_inicio: de,
      p_data_fim: ate,
      p_barber_id: barberId ?? null,
    }),
    'horarios_disponiveis',
  )
}

/** Próximos agendamentos em aberto do cliente (RLS: só os dele). */
export async function proximosAgendamentos(supabase: Supabase, clientId: string) {
  return exigir(
    await supabase
      .from('appointments')
      .select('id, data_hora_inicio, data_hora_fim, tipo, barber_id, services(nome)')
      .eq('client_id', clientId)
      .eq('status', 'agendado')
      .gte('data_hora_fim', new Date().toISOString())
      .order('data_hora_inicio'),
    'proximos_agendamentos',
  )
}
