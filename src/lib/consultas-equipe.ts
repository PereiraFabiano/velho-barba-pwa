'use client'

import { createClient } from '@/lib/supabase/client'
import { obter, type Consulta } from '@/lib/cache-consultas'
import {
  cadernetaEmAberto,
  exigir,
  horariosLivres,
  listarBarbeiros,
  modelosDePacote,
  pacotesDoCliente,
  servicosAtivos,
  type Supabase,
} from '@/lib/dados'
import { instanteSP, intervaloDoDia } from '@/lib/agenda'
import { pacotesAgendaveis, type PacoteAgendavel } from '@/lib/creditos-agendamento'
import { hojeSP, inicioDoMes, somarDias } from '@/lib/format'
import { periodoDaVisao } from '@/lib/planner'
import type { TurnoLembrete } from '@/types/database'

// Consultas das telas da equipe, feitas direto do navegador ao Supabase (sem passar pela Vercel).
// Segurança: RLS + RPCs que checam o role — o navegador só recebe o que o usuário logado já podia ler.

const lista = <T,>(chave: string, buscar: (sb: Supabase) => Promise<T>): Consulta<T> => ({
  chave,
  buscar: () => buscar(createClient()),
})

// --- Cadastros ---------------------------------------------------------------------------

export const consultaBarbeiros = lista('barbeiros', listarBarbeiros)
export const consultaServicos = lista('servicos', servicosAtivos)
export const consultaModelos = lista('modelos', (sb) => modelosDePacote(sb, { apenasAtivos: false }))

const PAGINA_CLIENTES = 1000 // máximo de linhas por resposta da API

/** Todos os clientes ativos (a busca por nome/telefone é feita na memória). */
export const consultaClientes = lista('clientes', async (sb) => {
  const pagina = async (de: number) =>
    exigir(
      await sb
        .from('profiles')
        .select('id, nome_completo, telefone, auth_user_id, client_packages!client_packages_client_id_fkey(status)')
        .eq('role', 'client')
        .eq('ativo', true)
        .order('nome_completo')
        .order('id')
        .range(de, de + PAGINA_CLIENTES - 1),
      'clientes',
    )
  const todos = await pagina(0)
  for (let n = todos.length; n === PAGINA_CLIENTES; ) {
    const mais = await pagina(todos.length)
    todos.push(...mais)
    n = mais.length
  }
  return todos
})

export type ClienteEquipe = { id: string; nome_completo: string; telefone: string | null }

const semAcento = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

/** Busca na memória: só dígitos (3+) procura no telefone; o resto, no nome (sem diferenciar acentos). */
export function filtrarClientes<T extends ClienteEquipe>(clientes: T[], busca: string): T[] {
  const q = semAcento(busca).trim().replace(/\s+/g, ' ')
  if (!q) return clientes
  const digitos = q.replace(/\D/g, '')
  if (digitos.length >= 3 && !/[a-z]/.test(q)) return clientes.filter((c) => c.telefone?.includes(digitos))
  return clientes.filter((c) => semAcento(c.nome_completo).includes(q))
}

/** Créditos que o cliente pode usar num agendamento. */
export function consultaPacotesAgendaveis(clienteId: string): Consulta<PacoteAgendavel[]> {
  return lista(`pacotes-cliente|${clienteId}`, async (sb) => pacotesAgendaveis(await pacotesDoCliente(sb, clienteId), hojeSP()))
}

// --- Produtos e caderneta ------------------------------------------------------------------

/** Catálogo inteiro (a tela de venda mostra só os ativos). */
export const consultaProdutos = lista('produtos', async (sb) =>
  exigir(
    await sb
      .from('products')
      .select('id, nome, categoria, preco_centavos, ativo')
      .order('ativo', { ascending: false })
      .order('nome'),
    'produtos',
  ),
)

/** Itens em aberto + últimos recebimentos (o RLS só entrega os recebimentos ao admin). */
export const consultaCaderneta = (clienteId: string) =>
  lista(`caderneta|${clienteId}`, async (sb) => {
    const [itens, pagamentos] = await Promise.all([
      cadernetaEmAberto(sb, clienteId),
      sb
        .from('tab_payments')
        .select('id, valor_pago_centavos, desconto_centavos, forma_pagamento, data_pagamento')
        .eq('client_id', clienteId)
        .order('data_pagamento', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(10)
        .then((r) => exigir(r, 'caderneta_pagamentos')),
    ])
    return { itens, pagamentos }
  })

// --- Agenda ------------------------------------------------------------------------------

async function agendamentosDoPeriodo(sb: Supabase, de: string, ate: string) {
  return exigir(
    await sb
      .from('appointments')
      .select(
        'id, data_hora_inicio, data_hora_fim, status, tipo, client_id, barber_id, service_id, client_package_id, confirmed_at, services(nome), cliente:profiles!appointments_client_id_fkey(nome_completo, telefone)',
      )
      .gte('data_hora_inicio', instanteSP(de))
      .lt('data_hora_inicio', instanteSP(somarDias(ate, 1)))
      .order('data_hora_inicio')
      .order('barber_id'),
    'agenda_periodo',
  )
}

/** Saldo, observação interna e valor combinado: o que os cards do dia mostram além da grade. */
async function detalhesDosAgendamentos(sb: Supabase, ags: Awaited<ReturnType<typeof agendamentosDoPeriodo>>) {
  if (!ags.length) return { observacoes: [], pacotes: [], valores: [] }
  const abertos = ags.filter((a) => a.tipo === 'avulso' && a.status === 'agendado').map((a) => a.id)
  const [observacoes, pacotes, valores] = await Promise.all([
    // Observação interna não é legível pela API (o cliente leria a dele): vem por RPC só da equipe.
    sb.rpc('observacoes_agendamentos', { p_ids: ags.map((a) => a.id) }).then((r) => exigir(r, 'observacoes_agenda')),
    sb
      .from('client_packages')
      .select(
        'id, client_id, client_package_credits(service_id, quantidade_total, quantidade_usada, quantidade_reservada, services(nome))',
      )
      .in('client_id', [...new Set(ags.map((a) => a.client_id))])
      .eq('status', 'ativo')
      .then((r) => exigir(r, 'saldos_agenda')),
    // Valor combinado dos avulsos em aberto: pré-preenche a cobrança ao concluir
    abertos.length
      ? sb.rpc('valores_agendamentos_abertos', { p_ids: abertos }).then((r) => exigir(r, 'valores_agenda'))
      : Promise.resolve([]),
  ])
  return { observacoes, pacotes, valores }
}

async function dadosDaAgenda(sb: Supabase, de: string, ate: string, comLivres: boolean) {
  const livresDe = de > hojeSP() ? de : hojeSP()
  const [agendamentos, bloqueios, expediente, livres] = await Promise.all([
    agendamentosDoPeriodo(sb, de, ate),
    sb
      .from('schedule_blocks')
      .select('id, barber_id, inicio, fim, motivo')
      .lt('inicio', instanteSP(somarDias(ate, 1)))
      .gt('fim', instanteSP(de))
      .order('inicio')
      .then((r) => exigir(r, 'agenda_bloqueios')),
    sb
      .from('barber_hours')
      .select('barber_id, dia_semana, hora_abertura, hora_fechamento, almoco_inicio, almoco_fim, ativo')
      .then((r) => exigir(r, 'agenda_expediente')),
    // Espaços livres: grade do serviço mais curto — o assistente confere o serviço escolhido.
    comLivres && livresDe <= ate
      ? obter(consultaServicos).then((servicos) => {
          const curto = [...servicos].sort((a, b) => a.duracao_minutos - b.duracao_minutos)[0]
          return curto ? horariosLivres(sb, { serviceId: curto.id, de: livresDe, ate }) : []
        })
      : Promise.resolve([]),
  ])
  return { agendamentos, bloqueios, expediente, livres }
}

export type DadosAgenda = Awaited<ReturnType<typeof dadosDaAgenda>> & {
  /** null = ainda chegando (a grade aparece antes dos detalhes dos cards) */
  detalhes: Awaited<ReturnType<typeof detalhesDosAgendamentos>> | null
}

/**
 * Agenda de TODOS os barbeiros no período. Dia e Semana dividem a mesma consulta (a semana da data) e o filtro
 * de barbeiro é aplicado na memória: trocar de barbeiro, de dia na semana ou de Dia/Semana não depende da rede.
 */
export function consultaAgenda(visao: 'semana' | 'mes', data: string): Consulta<DadosAgenda> {
  const { de, ate } = periodoDaVisao(visao, data)
  return {
    chave: `agenda|${de}|${ate}`,
    buscar: async (parcial) => {
      const sb = createClient()
      const base = await dadosDaAgenda(sb, de, ate, visao === 'semana')
      if (visao === 'mes') return { ...base, detalhes: null }
      parcial({ ...base, detalhes: null })
      return { ...base, detalhes: await detalhesDosAgendamentos(sb, base.agendamentos) }
    },
  }
}

/** Cores do mini-calendário (por barbeiro; nulo = todos). `mes`: AAAA-MM. */
export const consultaResumoMes = (mes: string, barberId: string | null) =>
  lista(`resumo-mes|${mes}|${barberId ?? 'todos'}`, async (sb) =>
    exigir(
      await sb.rpc('resumo_mes_agenda', {
        p_ano: Number(mes.slice(0, 4)),
        p_mes: Number(mes.slice(5, 7)),
        p_barber_id: barberId,
      }),
      'resumo_mes_agenda',
    ),
  )

// --- Financeiro (o banco recusa quem não é admin) --------------------------------------------

export const consultaCaixa = (de: string, ate: string) =>
  lista(`caixa|${de}|${ate}`, async (sb) => {
    const [resumo, extrato] = await Promise.all([
      sb.rpc('caixa_resumo', { p_inicio: de, p_fim: ate }).then((r) => exigir(r, 'caixa_resumo')),
      sb.rpc('caixa_extrato', { p_inicio: de, p_fim: ate }).then((r) => exigir(r, 'caixa_extrato')),
    ])
    return { resumo, extrato }
  })

export const consultaCadeiras = (de: string, ate: string) =>
  lista(`cadeiras|${de}|${ate}`, async (sb) =>
    exigir(await sb.rpc('desempenho_cadeiras', { p_inicio: de, p_fim: ate }), 'desempenho_cadeiras'),
  )

/** Dias do mês com entrada no caixa (pontos do mini-calendário). `mes`: AAAA-MM. */
export const consultaResumoCaixa = (mes: string) =>
  lista(`resumo-caixa|${mes}`, async (sb) =>
    exigir(
      await sb.rpc('resumo_mes_caixa', { p_ano: Number(mes.slice(0, 4)), p_mes: Number(mes.slice(5, 7)) }),
      'resumo_mes_caixa',
    ),
  )

/** Clientes com saldo em aberto na caderneta, do maior para o menor. */
/** Saídas do caixa no período (só o admin lê: RLS). */
export const consultaDespesas = (de: string, ate: string) =>
  lista(`despesas|${de}|${ate}`, async (sb) =>
    exigir(
      await sb
        .from('expenses')
        .select('id, description, category, amount, expense_date, payment_method, barber_id, notes, created_at')
        .gte('expense_date', de)
        .lte('expense_date', ate)
        .order('expense_date', { ascending: false })
        .order('created_at', { ascending: false }),
      'despesas',
    ),
  )

export const consultaAReceber = lista('a-receber', async (sb) =>
  exigir(await sb.rpc('caderneta_a_receber'), 'caderneta_a_receber'),
)

// --- Painel --------------------------------------------------------------------------------

/** Valor combinado de um avulso em aberto (concluir pelo painel). */
export const consultaValorAberto = (id: string) =>
  lista(`valor-aberto|${id}`, async (sb) =>
    exigir(await sb.rpc('valores_agendamentos_abertos', { p_ids: [id] }), 'valor_aberto'),
  )

/** Lembretes do turno (só admin; o banco recusa os demais). `hoje` na chave: virou o dia, nova lista. */
export const consultaLembretes = (turno: TurnoLembrete, hoje: string) =>
  lista(`lembretes|${turno}|${hoje}`, async (sb) =>
    exigir(await sb.rpc('lembretes_turno', { p_turno: turno }), 'lembretes_turno'),
  )

/** Agendamentos de hoje e de amanhã (lembretes). */
export const consultaPainelDia = (hoje: string) =>
  lista(`painel-dia|${hoje}`, async (sb) =>
    exigir(
      await sb
        .from('appointments')
        .select(
          'id, data_hora_inicio, data_hora_fim, status, tipo, client_id, barber_id, services(nome), cliente:profiles!appointments_client_id_fkey(nome_completo, telefone)',
        )
        .gte('data_hora_inicio', intervaloDoDia(hoje).inicio)
        .lt('data_hora_inicio', intervaloDoDia(somarDias(hoje, 1)).fim)
        .neq('status', 'cancelado')
        .order('data_hora_inicio'),
      'painel_dia',
    ),
  )

export const consultaPainelPacotes = lista('painel-pacotes', async (sb) =>
  exigir(
    await sb
      .from('client_packages')
      .select(
        'id, client_id, nome_pacote_snapshot, data_vencimento, cliente:profiles!client_packages_client_id_fkey(nome_completo, telefone), client_package_credits(quantidade_total, quantidade_usada, quantidade_reservada, services(nome))',
      )
      .eq('status', 'ativo')
      .order('data_vencimento', { ascending: true, nullsFirst: false }),
    'painel_pacotes',
  ),
)

export const consultaFaturamento = (hoje: string) =>
  lista(`faturamento|${hoje}`, async (sb) =>
    exigir(await sb.rpc('painel_financeiro', { p_inicio: inicioDoMes(hoje), p_fim: hoje }), 'painel_financeiro'),
  )
