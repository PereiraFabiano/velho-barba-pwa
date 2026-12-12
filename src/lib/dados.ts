import 'server-only'
import { createClient } from '@/lib/supabase/server'
import type { Credito } from '@/components/ui/creditos'
import type { StatusPacote, FormaPagamento } from '@/types/database'

type SupabaseServer = Awaited<ReturnType<typeof createClient>>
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

export async function servicosAtivos(supabase: SupabaseServer) {
  return exigir(
    await supabase
      .from('services')
      .select('id, nome, duracao_minutos, preco_avulso_centavos')
      .eq('ativo', true)
      .order('nome'),
    'servicos',
  )
}

export async function modelosDePacote(supabase: SupabaseServer, { apenasAtivos }: { apenasAtivos: boolean }) {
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
  valor_pago_centavos: number
  forma_pagamento: FormaPagamento
  creditos: Credito[]
}

/** Pacotes do cliente (todos os ciclos), mais recentes primeiro. */
export async function pacotesDoCliente(supabase: SupabaseServer, clientId: string): Promise<PacoteCliente[]> {
  const pacotes = exigir(
    await supabase
      .from('client_packages')
      .select(
        'id, nome_pacote_snapshot, status, data_pagamento, data_vencimento, valor_pago_centavos, forma_pagamento, created_at, client_package_credits(service_id, quantidade_total, quantidade_usada, quantidade_reservada, services(nome))',
      )
      .eq('client_id', clientId)
      .order('data_pagamento', { ascending: false })
      .order('created_at', { ascending: false }),
    'pacotes_cliente',
  )
  return pacotes.map((p) => ({
    id: p.id,
    nome: p.nome_pacote_snapshot,
    status: p.status,
    data_pagamento: p.data_pagamento,
    data_vencimento: p.data_vencimento,
    valor_pago_centavos: p.valor_pago_centavos,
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

export async function historicoDoCliente(supabase: SupabaseServer, clientId: string, limite = 100) {
  return exigir(
    await supabase.rpc('historico_servicos', { p_client_id: clientId, p_limite: limite }),
    'historico',
  )
}

// --- Agenda -----------------------------------------------------------------------

/** Barbeiros ativos (via RPC: clientes não leem profiles da equipe). */
export async function listarBarbeiros(supabase: SupabaseServer) {
  return exigir(await supabase.rpc('listar_barbeiros'), 'barbeiros')
}

/** Horários livres por (horário, barbeiro). barberId nulo = todos. */
export async function horariosLivres(
  supabase: SupabaseServer,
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
export async function proximosAgendamentos(supabase: SupabaseServer, clientId: string) {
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
