'use client'

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react'
import { CalendarDays, ChevronRight, Clock, Info, Package, Scissors, Shuffle, UserRound, Users } from 'lucide-react'
import type { SlotLivre } from '@/lib/agenda'
import {
  creditosDoServico,
  creditosNaData,
  limiteDosCreditos,
  textoRestam,
  totalLivres,
  type PacoteAgendavel,
} from '@/lib/creditos-agendamento'
import {
  dataSP,
  formatarData,
  formatarDataAmigavel,
  formatarHora,
  formatarMoeda,
  formatarTelefone,
  primeiroNome,
} from '@/lib/format'
import { ConfirmarAgendamento, type OpcaoPagamento } from '@/components/agenda/confirmar-agendamento'
import { EscolhaHorario, EsqueletoHorarios, horariosDoDia, horariosEmCache } from '@/components/agenda/escolha-horario'
import { Aviso } from '@/components/ui/form'
import { FalhaConsulta } from '@/components/admin/estado-consulta'

export type ServicoAgendavel = { id: string; nome: string; duracao_minutos: number; preco_avulso_centavos: number }
export type BarbeiroAgendavel = { id: string; nome_completo: string; atende: boolean }

/** Etapas. 0 (cliente) só existe para a equipe; 4 (desempate), só com "sem preferência" e dois barbeiros livres. */
type Etapa = 0 | 1 | 2 | 3 | 4 | 5

type Estado = {
  servicoId: string | null
  /** id do barbeiro ou 'qualquer' */
  barbeiro: string | null
  slot: SlotLivre | null
  /** desempate: id do barbeiro ou 'qualquer' */
  com: string | null
  /** posição do calendário (voltar ao passo 3 reabre no mesmo dia) */
  mes: string | null
  dia: string | null
  /** horário tocado na grade da agenda (HH:mm): vai direto para a confirmação se couber o serviço */
  hora: string | null
  conferencia: 'conferindo' | 'ocupado' | null
}

export type ClienteAssistente = { id: string; nome_completo: string; telefone: string | null }

/** Agendamento feito pela equipe: escolhe o cliente antes e pode chegar com dia/barbeiro/hora da agenda. */
export type ModoEquipe = {
  cliente: ClienteAssistente | null
  aoMudarCliente: (cliente: ClienteAssistente | null) => void
  /** Lista para escolher o cliente (etapa 0) */
  Seletor: ComponentType<{ aoEscolher: (cliente: ClienteAssistente) => void }>
  erroPacotes: boolean
  aoTentarPacotes: () => void
  preDia: string | null
  preBarbeiro: string | null
  preHora: string | null
}

/**
 * Assistente de agendamento inteiro no navegador: (cliente) → serviço → barbeiro → quando → (desempate) → confirmação.
 * Usado pelo cliente (/app/agendar) e pela equipe (/admin/agenda/novo). Trocar de passo é só estado local (0 ms).
 * O único passo que busca dados é "Quando?" (RPCs pelo cliente Supabase do navegador, com cache em memória),
 * e o único que grava é a confirmação (Server Action → agendar_horario, que revalida tudo no banco).
 *
 * Cada passo empilha uma entrada no histórico (pushState, sem navegação do Next): o Voltar do Android e o
 * gesto de voltar do iPhone recuam um passo em vez de sair da tela.
 */
export function AssistenteAgendamento({
  servicos,
  barbeiros,
  pacotes,
  hoje,
  ultimoDia,
  equipe,
}: {
  servicos: ServicoAgendavel[]
  barbeiros: BarbeiroAgendavel[]
  /** undefined = os créditos do cliente ainda estão chegando (só equipe) */
  pacotes: PacoteAgendavel[] | undefined
  hoje: string
  ultimoDia: string
  equipe?: ModoEquipe
}) {
  const atendem = useMemo(() => barbeiros.filter((b) => b.atende), [barbeiros])
  const nomes = useMemo(() => Object.fromEntries(barbeiros.map((b) => [b.id, b.nome_completo])), [barbeiros])
  const nomeBarbeiro = (id: string) => nomes[id] ?? 'Barbeiro'

  const primeira: Etapa = equipe ? 0 : 1
  // Estado de partida, com o que veio do toque na agenda (data passada e barbeiro que não atende são ignorados)
  const [inicial] = useState<Estado>(() => {
    const dia = equipe?.preDia && equipe.preDia >= hoje && equipe.preDia <= ultimoDia ? equipe.preDia : null
    const barbeiro = atendem.find((b) => b.id === equipe?.preBarbeiro)?.id ?? null
    const hora = dia && barbeiro ? (equipe?.preHora ?? null) : null
    return {
      servicoId: null,
      barbeiro,
      slot: null,
      com: null,
      mes: dia?.slice(0, 7) ?? null,
      dia,
      hora,
      conferencia: null,
    }
  })
  const [estado, setEstado] = useState<Estado>(inicial)
  // Etapas abertas, na ordem do histórico (a primeira é a entrada original da página)
  const pilha = useRef<Etapa[]>([primeira])
  /** "Trocar" para uma etapa que foi pulada: a entrada do histórico onde paramos vira essa etapa. */
  const renomear = useRef<Etapa | null>(null)

  const cliente = equipe?.cliente ?? null
  const aoMudarCliente = equipe?.aoMudarCliente
  const servico = servicos.find((s) => s.id === estado.servicoId) ?? null
  const creditos = useMemo(() => (servico && pacotes ? creditosDoServico(pacotes, servico.id) : []), [pacotes, servico])
  const restam = totalLivres(creditos)
  const qualquer = estado.barbeiro === 'qualquer'
  const barberId = qualquer ? null : estado.barbeiro

  const etapa: Etapa =
    equipe && !cliente
      ? 0
      : !servico
        ? 1
        : !estado.barbeiro
          ? 2
          : !estado.slot
            ? 3
            : qualquer && estado.slot.barbeiros.length > 1 && !estado.com
              ? 4
              : 5

  // --- Histórico --------------------------------------------------------------------
  /** Volta para a etapa `alvo`: limpa a escolha dela e as seguintes. */
  const recuar = useCallback(
    (alvo: Etapa) => {
      if (alvo === 0) aoMudarCliente?.(null)
      setEstado((e) => {
        if (alvo <= 1) return inicial
        if (alvo === 2) return { ...inicial, servicoId: e.servicoId, barbeiro: null, hora: null }
        if (alvo === 3) return { ...e, slot: null, com: null, hora: null, conferencia: null }
        if (alvo === 4) return { ...e, com: null }
        return e
      })
    },
    [aoMudarCliente, inicial],
  )

  useEffect(() => {
    // Recarregar no meio do fluxo volta ao começo: limpa a etapa da URL
    if (new URLSearchParams(window.location.search).has('etapa'))
      window.history.replaceState(null, '', urlDaEtapa(null))
    const aoVoltar = () => {
      const pulada = renomear.current
      renomear.current = null
      if (pulada !== null) {
        pilha.current = [...pilha.current.slice(0, indiceNaPilha(pilha.current, pulada) + 1), pulada]
        window.history.replaceState(null, '', urlDaEtapa(pulada))
        recuar(pulada)
      } else {
        const alvo = Number(new URLSearchParams(window.location.search).get('etapa') ?? primeira) as Etapa
        const i = pilha.current.lastIndexOf(alvo)
        pilha.current = i >= 0 ? pilha.current.slice(0, i + 1) : [primeira]
        recuar(i >= 0 ? alvo : primeira)
      }
      window.scrollTo({ top: 0 })
    }
    window.addEventListener('popstate', aoVoltar)
    return () => window.removeEventListener('popstate', aoVoltar)
  }, [primeira, recuar])

  // O Next guarda a tela escondida com o estado (Activity): ao sair, zera para o próximo agendamento começar limpo
  useLayoutEffect(
    () => () => {
      pilha.current = [primeira]
      renomear.current = null
      setEstado(inicial)
      aoMudarCliente?.(null)
    },
    [aoMudarCliente, inicial, primeira],
  )

  /** Avança: muda o estado na hora e empilha a nova etapa no histórico. */
  const avancar = useCallback((proxima: Etapa, mudar: (e: Estado) => Estado) => {
    setEstado(mudar)
    pilha.current = [...pilha.current, proxima]
    window.history.pushState(null, '', urlDaEtapa(proxima))
    window.scrollTo({ top: 0 })
  }, [])

  /** "Trocar": volta pelo histórico até a etapa (o popstate limpa o estado). */
  function voltarPara(alvo: Etapa) {
    const i = indiceNaPilha(pilha.current, alvo)
    const pulada = pilha.current[i] !== alvo // ex.: barbeiro que já veio escolhido da agenda
    const passos = pilha.current.length - 1 - (pulada ? i + 1 : i)
    if (passos > 0) {
      renomear.current = pulada ? alvo : null
      window.history.go(-passos)
      return
    }
    if (pulada) {
      pilha.current = [...pilha.current.slice(0, i + 1), alvo]
      window.history.replaceState(null, '', urlDaEtapa(alvo))
    }
    recuar(alvo)
  }

  // --- Horário tocado na agenda --------------------------------------------------------
  const { dia: preDia, barbeiro: preBarbeiro, hora: preHora } = inicial
  useEffect(() => {
    // Já confere todos os serviços enquanto o cliente é escolhido: a confirmação abre na hora
    if (!preHora || !preDia) return
    for (const s of servicos) {
      horariosDoDia({ serviceId: s.id, barberId: preBarbeiro, hoje, ultimoDia }, preDia).catch(() => {})
    }
  }, [preHora, preDia, preBarbeiro, servicos, hoje, ultimoDia])

  function escolherServico(serviceId: string) {
    const { barbeiro, dia, hora } = estado
    if (!barbeiro) return avancar(2, (e) => ({ ...e, servicoId: serviceId }))
    if (!hora || !dia) return avancar(3, (e) => ({ ...e, servicoId: serviceId }))

    const ctx = { serviceId, barberId: barbeiro, hoje, ultimoDia }
    const achar = (slots: SlotLivre[]) => slots.find((s) => formatarHora(s.inicio) === hora) ?? null
    const prontos = horariosEmCache(ctx, dia)
    if (prontos) {
      const slot = achar(prontos)
      return avancar(slot ? 5 : 3, (e) => ({ ...e, servicoId: serviceId, slot, conferencia: slot ? null : 'ocupado' }))
    }
    avancar(3, (e) => ({ ...e, servicoId: serviceId, conferencia: 'conferindo' }))
    const concluir = (slot: SlotLivre | null, conferencia: Estado['conferencia']) =>
      setEstado((e) => (e.conferencia === 'conferindo' && e.servicoId === serviceId ? { ...e, slot, conferencia } : e))
    horariosDoDia(ctx, dia).then(
      (slots) => {
        const slot = achar(slots)
        concluir(slot, slot ? null : 'ocupado')
      },
      () => concluir(null, null), // o calendário mostra o erro com "Tentar de novo"
    )
  }

  // --- Peças do resumo ------------------------------------------------------------------
  const resumoServico = servico && (
    <ItemResumo
      icone={<Scissors className="size-4" aria-hidden />}
      rotulo="Serviço"
      valor={servico.nome}
      detalhe={
        !pacotes
          ? undefined
          : restam > 0
            ? `Crédito do pacote — ${textoRestam(restam)}`
            : `${formatarMoeda(servico.preco_avulso_centavos)} avulso`
      }
      aoTrocar={() => voltarPara(1)}
    />
  )
  const resumoBarbeiro = estado.barbeiro && (
    <ItemResumo
      icone={qualquer ? <Users className="size-4" aria-hidden /> : <UserRound className="size-4" aria-hidden />}
      rotulo="Barbeiro"
      valor={qualquer ? 'Sem preferência' : nomeBarbeiro(estado.barbeiro)}
      aoTrocar={() => voltarPara(2)}
    />
  )

  const resumoCliente = cliente && (
    <Resumo>
      <ItemResumo
        icone={<UserRound className="size-4" aria-hidden />}
        rotulo="Cliente"
        valor={cliente.nome_completo}
        detalhe={formatarTelefone(cliente.telefone) || undefined}
        aoTrocar={() => voltarPara(0)}
      />
    </Resumo>
  )

  // --- 0. Cliente (equipe) -------------------------------------------------------------
  if (equipe && etapa === 0) {
    return (
      <section className="space-y-3">
        <h2 className="font-semibold">Para qual cliente?</h2>
        <equipe.Seletor
          aoEscolher={(c) => {
            equipe.aoMudarCliente(c)
            avancar(1, (e) => e)
          }}
        />
      </section>
    )
  }

  // --- 1. Serviço -------------------------------------------------------------------
  if (etapa === 1) {
    return (
      <div className="space-y-5">
        {resumoCliente}
        <Passo numero={1} titulo="Qual serviço?">
          {servicos.length ? (
            <ul className="space-y-2">
              {servicos.map((s) => {
                const n = pacotes ? totalLivres(creditosDoServico(pacotes, s.id)) : 0
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => escolherServico(s.id)}
                      className="flex w-full cursor-pointer items-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 px-4 py-4 text-left transition hover:border-zinc-700 active:scale-[0.99]"
                    >
                      <Scissors className="size-5 shrink-0 text-amber-400" aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">{s.nome}</span>
                        <span className="block text-xs text-zinc-500">{s.duracao_minutos} min</span>
                      </span>
                      {!pacotes && !equipe?.erroPacotes ? (
                        <span
                          className="h-5 w-20 shrink-0 animate-pulse rounded bg-zinc-800"
                          role="status"
                          aria-label="Buscando créditos"
                        />
                      ) : n > 0 ? (
                        <span className="shrink-0 rounded-full bg-amber-400/10 px-2.5 py-1 text-right text-xs font-medium text-amber-300">
                          Usar crédito do pacote
                          <span className="block text-amber-400/80">{textoRestam(n)}</span>
                        </span>
                      ) : (
                        <span className="shrink-0 font-semibold text-zinc-200">
                          {formatarMoeda(s.preco_avulso_centavos)}
                        </span>
                      )}
                      <ChevronRight className="size-5 shrink-0 text-zinc-600" aria-hidden />
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <Vazio>Nenhum serviço disponível no momento.</Vazio>
          )}
        </Passo>
      </div>
    )
  }

  // A partir daqui o serviço está escolhido
  const s = servico!

  // --- 2. Barbeiro ----------------------------------------------------------------------
  if (etapa === 2) {
    const escolher = (b: string) => avancar(3, (e) => ({ ...e, barbeiro: b }))
    return (
      <div className="space-y-5">
        {resumoCliente}
        <Resumo>{resumoServico}</Resumo>
        <Passo numero={2} titulo="Com quem?">
          {atendem.length ? (
            <ul className="space-y-2">
              {atendem.length > 1 && (
                <li>
                  <Opcao
                    aoEscolher={() => escolher('qualquer')}
                    icone={<Shuffle className="size-5" aria-hidden />}
                    titulo="Sem preferência"
                    descricao="Mostra os horários em que qualquer um dos barbeiros está livre"
                    destaque
                  />
                </li>
              )}
              {atendem.map((b) => (
                <li key={b.id}>
                  <Opcao
                    aoEscolher={() => escolher(b.id)}
                    icone={<Iniciais nome={b.nome_completo} />}
                    titulo={b.nome_completo}
                    descricao="Ver os horários livres deste barbeiro"
                  />
                </li>
              ))}
            </ul>
          ) : (
            <Vazio>Nenhum barbeiro com expediente cadastrado.</Vazio>
          )}
        </Passo>
      </div>
    )
  }

  // --- 3. Quando? -------------------------------------------------------------------------
  if (etapa === 3) {
    // Datas depois do vencimento continuam liberadas: entram como avulso (e são abatidas se renovar antes)
    const limite = restam > 0 ? limiteDosCreditos(creditos) : null
    return (
      <div className="space-y-5">
        {resumoCliente}
        <Resumo>
          {resumoServico}
          {resumoBarbeiro}
        </Resumo>
        {estado.conferencia === 'ocupado' && estado.dia && (
          <Aviso>
            {formatarDataAmigavel(estado.dia, hoje)} às {estado.hora} não está livre para {s.nome}
            {qualquer ? '' : ` com ${primeiroNome(nomeBarbeiro(estado.barbeiro!))}`}. Escolha outro horário.
          </Aviso>
        )}
        <Passo numero={3} titulo="Quando?">
          {estado.conferencia === 'conferindo' ? (
            <>
              <p className="text-sm text-zinc-400">Conferindo o horário das {estado.hora}...</p>
              <EsqueletoHorarios />
            </>
          ) : (
            <EscolhaHorario
              key={`${s.id}|${estado.barbeiro}`}
              serviceId={s.id}
              barberId={barberId}
              nomes={nomes}
              hoje={hoje}
              ultimoDia={ultimoDia}
              mesInicial={estado.mes ?? hoje.slice(0, 7)}
              diaInicial={estado.dia}
              aviso={
                limite ? (
                  <p className="flex items-start gap-2 text-xs text-zinc-400">
                    <Info className="mt-0.5 size-3.5 shrink-0 text-amber-400" aria-hidden />
                    <span>
                      {equipe ? 'O crédito do cliente' : 'Seu crédito'} vale até {formatarData(limite)}. Datas depois
                      disso entram como avulso — e são abatidas automaticamente se o pacote for renovado antes.
                    </span>
                  </p>
                ) : null
              }
              aoVerQualquer={
                !qualquer && atendem.length > 1
                  ? () =>
                      setEstado((e) => ({
                        ...e,
                        barbeiro: 'qualquer',
                        mes: null,
                        dia: null,
                        hora: null,
                        conferencia: null,
                      }))
                  : undefined
              }
              aoEscolherHorario={(slot, dia, mes) => {
                const desempate = qualquer && slot.barbeiros.length > 1
                avancar(desempate ? 4 : 5, (e) => ({ ...e, slot, dia, mes, com: null, hora: null, conferencia: null }))
              }}
            />
          )}
        </Passo>
      </div>
    )
  }

  const slot = estado.slot!
  const dataEscolhida = dataSP(slot.inicio)
  const resumoQuando = (
    <ItemResumo
      icone={<CalendarDays className="size-4" aria-hidden />}
      rotulo="Quando"
      valor={`${formatarDataAmigavel(dataEscolhida, hoje)} às ${formatarHora(slot.inicio)}`}
      detalhe={`${formatarHora(slot.inicio)} – ${formatarHora(slot.fim)}`}
      aoTrocar={() => voltarPara(3)}
    />
  )

  // --- 4. Desempate: os dois estão livres ---------------------------------------------
  if (etapa === 4) {
    const escolher = (com: string) => avancar(5, (e) => ({ ...e, com }))
    return (
      <div className="space-y-5">
        {resumoCliente}
        <Resumo>
          {resumoServico}
          {resumoQuando}
        </Resumo>
        <Passo numero={4} titulo="Os dois barbeiros estão livres neste horário. Com quem você prefere?">
          <ul className="space-y-2">
            {slot.barbeiros.map((id) => (
              <li key={id}>
                <Opcao
                  aoEscolher={() => escolher(id)}
                  icone={<Iniciais nome={nomeBarbeiro(id)} />}
                  titulo={nomeBarbeiro(id)}
                />
              </li>
            ))}
            <li>
              <Opcao
                aoEscolher={() => escolher('qualquer')}
                icone={<Shuffle className="size-5" aria-hidden />}
                titulo="Qualquer um"
                descricao="Tanto faz — a barbearia define"
                destaque
              />
            </li>
          </ul>
        </Passo>
      </div>
    )
  }

  // --- 5. Confirmação ------------------------------------------------------------------
  const automatico = qualquer && slot.barbeiros.length === 1
  const barbeiroFinal = !qualquer
    ? estado.barbeiro!
    : automatico
      ? slot.barbeiros[0]
      : estado.com === 'qualquer'
        ? null
        : estado.com
  const validos = creditosNaData(creditos, dataEscolhida)
  const avulso: OpcaoPagamento = {
    modo: 'avulso',
    titulo: `Avulso — ${formatarMoeda(s.preco_avulso_centavos)}`,
    descricao: 'Pagamento na barbearia',
  }
  const credito: OpcaoPagamento | null = validos.length
    ? {
        modo: 'pacote',
        titulo: 'Usar crédito do pacote',
        descricao: `${validos[0].pacote.nome} — ${textoRestam(totalLivres(validos))}; ficará reservado até o atendimento`,
      }
    : null
  // Cliente: crédito sempre que houver (nunca cobra avulso por engano). Equipe: escolhe.
  const opcoes = credito ? (equipe ? [credito, avulso] : [credito]) : [avulso]

  return (
    <div className="space-y-5">
      {resumoCliente}
      <Passo numero={qualquer && !automatico ? 5 : 4} titulo="Confirme o agendamento">
        <div className="space-y-4">
          <Resumo>
            {resumoServico}
            {resumoQuando}
            <ItemResumo
              icone={<UserRound className="size-4" aria-hidden />}
              rotulo="Barbeiro"
              valor={barbeiroFinal ? nomeBarbeiro(barbeiroFinal) : 'Qualquer um dos barbeiros livres'}
              detalhe={
                automatico
                  ? 'Atribuído automaticamente — é o único livre neste horário'
                  : barbeiroFinal
                    ? undefined
                    : 'Definido ao confirmar (você verá o nome na tela inicial)'
              }
              aoTrocar={() => voltarPara(qualquer && !automatico ? 4 : 2)}
            />
          </Resumo>
          {pacotes && !validos.length && (
            <p className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2.5 text-sm text-zinc-300">
              <Package className="mt-0.5 size-4 shrink-0 text-amber-400" aria-hidden />
              <span>
                Sem crédito de pacote disponível para esta data — será agendado como avulso.{' '}
                {equipe
                  ? 'Se o cliente renovar o pacote antes, o horário é abatido automaticamente.'
                  : 'Se você renovar seu pacote antes, o horário será abatido automaticamente.'}
              </span>
            </p>
          )}
          {pacotes ? (
            <ConfirmarAgendamento
              key={`${slot.inicio}|${barbeiroFinal ?? ''}|${opcoes.length}${opcoes[0].modo}`}
              serviceId={s.id}
              inicio={slot.inicio}
              barberId={barbeiroFinal}
              clientId={cliente?.id}
              opcoes={opcoes}
              equipe={Boolean(equipe)}
              precoAvulsoCentavos={s.preco_avulso_centavos}
            />
          ) : equipe?.erroPacotes ? (
            // Sem saber o saldo não dá para oferecer pacote x avulso: não segue no escuro
            <FalhaConsulta aoTentar={equipe.aoTentarPacotes} />
          ) : (
            <div
              role="status"
              aria-label="Buscando créditos do cliente"
              className="h-32 animate-pulse rounded-xl bg-zinc-900"
            />
          )}
        </div>
      </Passo>
    </div>
  )
}

// --- Histórico ------------------------------------------------------------------------

/** URL atual com outra etapa (mantém o dia/barbeiro/hora que vieram da agenda). */
function urlDaEtapa(etapa: Etapa | null) {
  const q = new URLSearchParams(window.location.search)
  if (etapa === null) q.delete('etapa')
  else q.set('etapa', String(etapa))
  const busca = q.toString()
  return busca ? `?${busca}` : window.location.pathname
}

/** Entrada mais recente da etapa — ou, se ela foi pulada, da última etapa antes dela. */
function indiceNaPilha(pilha: Etapa[], alvo: Etapa) {
  const exata = pilha.lastIndexOf(alvo)
  if (exata >= 0) return exata
  let i = pilha.length - 1
  while (i > 0 && pilha[i] > alvo) i--
  return i
}

// --- Peças visuais ------------------------------------------------------------------

function Passo({ numero, titulo, children }: { numero: number; titulo: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="flex items-start gap-2.5 font-semibold">
        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-amber-500 text-xs font-bold text-zinc-950">
          {numero}
        </span>
        <span className="pt-0.5">{titulo}</span>
      </h2>
      {children}
    </section>
  )
}

function Resumo({ children }: { children: ReactNode }) {
  return <dl className="divide-y divide-zinc-800 rounded-2xl border border-zinc-800 bg-zinc-900/60">{children}</dl>
}

function ItemResumo({
  icone,
  rotulo,
  valor,
  detalhe,
  aoTrocar,
}: {
  icone: ReactNode
  rotulo: string
  valor: string
  detalhe?: string
  aoTrocar: () => void
}) {
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <span className="text-amber-400">{icone}</span>
      <div className="min-w-0 flex-1">
        <dt className="text-xs text-zinc-500">{rotulo}</dt>
        <dd className="font-medium first-letter:uppercase">{valor}</dd>
        {detalhe && <dd className="text-xs text-zinc-400">{detalhe}</dd>}
      </div>
      <button
        type="button"
        onClick={aoTrocar}
        className="shrink-0 cursor-pointer rounded-lg px-2 py-1 text-sm text-amber-400 hover:bg-zinc-800"
      >
        Trocar
      </button>
    </div>
  )
}

function Opcao({
  aoEscolher,
  icone,
  titulo,
  descricao,
  destaque,
}: {
  aoEscolher: () => void
  icone: ReactNode
  titulo: string
  descricao?: string
  destaque?: boolean
}) {
  return (
    <button
      type="button"
      onClick={aoEscolher}
      className={`flex w-full cursor-pointer items-center gap-3 rounded-2xl border px-4 py-4 text-left transition active:scale-[0.99] ${
        destaque
          ? 'border-amber-500/40 bg-amber-500/5 hover:border-amber-500/70'
          : 'border-zinc-800 bg-zinc-900/60 hover:border-zinc-700'
      }`}
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-amber-400">
        {icone}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{titulo}</span>
        {descricao && <span className="block text-xs text-zinc-500">{descricao}</span>}
      </span>
      <ChevronRight className="size-5 shrink-0 text-zinc-600" aria-hidden />
    </button>
  )
}

function Iniciais({ nome }: { nome: string }) {
  const partes = nome
    .replace(/\(.*?\)/g, '')
    .trim()
    .split(/\s+/)
  const ini = `${partes[0]?.[0] ?? ''}${partes.length > 1 ? (partes[partes.length - 1]?.[0] ?? '') : ''}`
  return <span className="text-sm font-semibold">{ini.toUpperCase()}</span>
}

function Vazio({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-2xl border border-dashed border-zinc-800 p-5 text-sm text-zinc-500">
      <Clock className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  )
}
