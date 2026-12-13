import Link from 'next/link'
import type { ReactNode } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, Clock, Info, Package, Scissors, Shuffle, UserRound, Users } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { horariosLivres, listarBarbeiros, pacotesDoCliente, servicosAtivos, type PacoteCliente } from '@/lib/dados'
import { DIAS_POR_JANELA, DIAS_VISIVEIS_AGENDA, dataDaUrl } from '@/lib/agenda'
import {
  dataSP,
  formatarData,
  formatarDataAmigavel,
  formatarDiaMes,
  formatarDiaSemana,
  formatarHora,
  formatarMoeda,
  hojeSP,
  primeiroNome,
  somarDias,
} from '@/lib/format'
import { disponivel } from '@/components/ui/creditos'
import { Aviso } from '@/components/ui/form'
import { ConfirmarAgendamento, type OpcaoPagamento } from '@/components/agenda/confirmar-agendamento'
import { SeletorData } from '@/components/agenda/seletor-data'

export type ParamsAssistente = {
  servico?: string
  /** id do barbeiro ou 'qualquer' */
  barbeiro?: string
  data?: string
  /** início do horário escolhido (ISO) */
  inicio?: string
  /** desempate quando os dois estão livres: id do barbeiro ou 'qualquer' */
  com?: string
  /** primeiro dia da janela de datas mostrada (AAAA-MM-DD) */
  de?: string
  /** horário pré-escolhido (HH:mm) no dia `data` — vem do clique num espaço livre da agenda */
  hora?: string
}

const CHAVES: (keyof ParamsAssistente)[] = ['servico', 'barbeiro', 'data', 'inicio', 'com', 'de', 'hora']

/** Lê os parâmetros do assistente de searchParams (só strings curtas). */
export function lerParamsAssistente(sp: Record<string, string | string[] | undefined>): ParamsAssistente {
  const p: ParamsAssistente = {}
  for (const k of CHAVES) {
    const v = sp[k]
    if (typeof v === 'string' && v.length > 0 && v.length <= 64) p[k] = v
  }
  return p
}

type CreditoServico = { pacote: PacoteCliente; livres: number }

/** Créditos livres do cliente para um serviço (pacotes ativos e ainda no prazo hoje). */
function creditosDoServico(pacotes: PacoteCliente[], serviceId: string, hoje: string): CreditoServico[] {
  return pacotes
    .filter((p) => p.status === 'ativo' && (!p.data_vencimento || p.data_vencimento >= hoje))
    .map((p) => {
      const c = p.creditos.find((c) => c.service_id === serviceId)
      return { pacote: p, livres: c ? disponivel(c) : 0 }
    })
    .filter((c) => c.livres > 0)
    .sort((a, b) => (a.pacote.data_vencimento ?? '9999').localeCompare(b.pacote.data_vencimento ?? '9999'))
}

/** Última data em que algum crédito ainda vale (null = algum pacote sem prazo). */
function limiteDosCreditos(creditos: CreditoServico[]): string | null {
  if (creditos.some((c) => !c.pacote.data_vencimento)) return null
  return creditos.reduce<string | null>((max, c) => {
    const v = c.pacote.data_vencimento!
    return !max || v > max ? v : max
  }, null)
}

/**
 * Fluxo de agendamento guiado pela URL (funciona com o botão Voltar e sem estado no client):
 * serviço → profissional → data/horário → (desempate entre barbeiros) → confirmação.
 * Usado pelo cliente (/app/agendar) e pela equipe (/admin/agenda/novo).
 */
export async function AssistenteAgendamento({
  base,
  fixos = {},
  clienteId,
  equipe,
  params,
}: {
  base: string
  /** Parâmetros mantidos em todos os links (ex.: cliente escolhido pela equipe). */
  fixos?: Record<string, string>
  clienteId: string
  equipe: boolean
  params: ParamsAssistente
}) {
  const supabase = await createClient()
  const [servicos, pacotes, barbeiros] = await Promise.all([
    servicosAtivos(supabase),
    pacotesDoCliente(supabase, clienteId),
    listarBarbeiros(supabase),
  ])
  const hoje = hojeSP()
  const atendem = barbeiros.filter((b) => b.atende)
  const nomeBarbeiro = (id: string) => barbeiros.find((b) => b.id === id)?.nome_completo ?? 'Barbeiro'

  const link = (mudancas: Partial<Record<keyof ParamsAssistente, string | undefined>>) => {
    const q = new URLSearchParams(fixos)
    const atual = { ...params, ...mudancas }
    for (const k of CHAVES) {
      const v = atual[k]
      if (v) q.set(k, v)
    }
    return `${base}?${q.toString()}`
  }

  // --- 1. Serviço -------------------------------------------------------------------
  const servico = servicos.find((s) => s.id === params.servico)
  if (!servico) {
    return (
      <Passo numero={1} titulo="Qual serviço?">
        {servicos.length ? (
          <ul className="space-y-2">
            {servicos.map((s) => {
              const creditos = creditosDoServico(pacotes, s.id, hoje)
              const restam = creditos.reduce((n, c) => n + c.livres, 0)
              return (
                <li key={s.id}>
                  <Link
                    href={link({ servico: s.id, inicio: undefined, com: undefined })}
                    className="flex items-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 px-4 py-4 transition hover:border-zinc-700 active:scale-[0.99]"
                  >
                    <Scissors className="size-5 shrink-0 text-amber-400" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{s.nome}</span>
                      <span className="block text-xs text-zinc-500">{s.duracao_minutos} min</span>
                    </span>
                    {restam > 0 ? (
                      <span className="shrink-0 rounded-full bg-amber-400/10 px-2.5 py-1 text-right text-xs font-medium text-amber-300">
                        Usar crédito do pacote
                        <span className="block text-amber-400/80">
                          {restam === 1 ? 'resta 1' : `restam ${restam}`}
                        </span>
                      </span>
                    ) : (
                      <span className="shrink-0 font-semibold text-zinc-200">{formatarMoeda(s.preco_avulso_centavos)}</span>
                    )}
                  </Link>
                </li>
              )
            })}
          </ul>
        ) : (
          <Vazio>Nenhum serviço disponível no momento.</Vazio>
        )}
      </Passo>
    )
  }

  const creditos = creditosDoServico(pacotes, servico.id, hoje)
  const restam = creditos.reduce((n, c) => n + c.livres, 0)
  // Datas depois do vencimento continuam liberadas: entram como avulso (e são abatidas se renovar antes).
  const limitePacote = restam > 0 ? limiteDosCreditos(creditos) : null

  const resumoServico = (
    <ItemResumo
      icone={<Scissors className="size-4" aria-hidden />}
      rotulo="Serviço"
      valor={servico.nome}
      detalhe={restam > 0 ? `Crédito do pacote — ${restam === 1 ? 'resta 1' : `restam ${restam}`}` : `${formatarMoeda(servico.preco_avulso_centavos)} avulso`}
      trocar={link({ servico: undefined, inicio: undefined, com: undefined })}
    />
  )

  // --- 2. Profissional ----------------------------------------------------------------
  const barbeiroValido = params.barbeiro === 'qualquer' || atendem.some((b) => b.id === params.barbeiro)
  if (!barbeiroValido) {
    return (
      <div className="space-y-5">
        <Resumo>{resumoServico}</Resumo>
        <Passo numero={2} titulo="Com quem?">
          {atendem.length ? (
            <ul className="space-y-2">
              {atendem.length > 1 && (
                <li>
                  <OpcaoLink
                    href={link({ barbeiro: 'qualquer', inicio: undefined, com: undefined })}
                    icone={<Shuffle className="size-5" aria-hidden />}
                    titulo="Sem preferência"
                    descricao="Mostra os horários em que qualquer um dos barbeiros está livre"
                    destaque
                  />
                </li>
              )}
              {atendem.map((b) => (
                <li key={b.id}>
                  <OpcaoLink
                    href={link({ barbeiro: b.id, inicio: undefined, com: undefined })}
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

  const qualquer = params.barbeiro === 'qualquer'
  const resumoBarbeiro = (
    <ItemResumo
      icone={qualquer ? <Users className="size-4" aria-hidden /> : <UserRound className="size-4" aria-hidden />}
      rotulo="Barbeiro"
      valor={qualquer ? 'Sem preferência' : nomeBarbeiro(params.barbeiro!)}
      trocar={link({ barbeiro: undefined, inicio: undefined, com: undefined, hora: undefined })}
    />
  )

  // --- 3. Data e horário --------------------------------------------------------------
  // O ano todo fica disponível, consultado em janelas de DIAS_POR_JANELA dias (a API devolve no máx. 1000 linhas).
  const ultimoDia = somarDias(hoje, DIAS_VISIVEIS_AGENDA - 1)
  const pedido = dataDaUrl(params.de ?? params.data, hoje)
  const de = pedido < hoje ? hoje : pedido > ultimoDia ? ultimoDia : pedido
  const ate = somarDias(de, DIAS_POR_JANELA - 1) < ultimoDia ? somarDias(de, DIAS_POR_JANELA - 1) : ultimoDia
  const janelaAnterior = de > hoje ? somarDias(de, -DIAS_POR_JANELA) : null
  const proximaJanela = ate < ultimoDia ? somarDias(ate, 1) : null
  const livres = await horariosLivres(supabase, {
    serviceId: servico.id,
    de: hoje,
    ate,
    barberId: qualquer ? null : params.barbeiro,
  })

  // dia -> horário -> barbeiros livres
  const porDia = new Map<string, Map<number, { inicio: string; fim: string; barbeiros: string[] }>>()
  for (const h of livres) {
    const dia = porDia.get(h.data) ?? new Map()
    const chave = new Date(h.inicio).getTime()
    const slot = dia.get(chave) ?? { inicio: h.inicio, fim: h.fim, barbeiros: [] }
    slot.barbeiros.push(h.barber_id)
    dia.set(chave, slot)
    porDia.set(h.data, dia)
  }
  const dias = [...porDia.keys()].sort()
  const diaSel = params.data && porDia.has(params.data) ? params.data : dias[0]
  // Horário pré-escolhido na agenda da equipe (data + hora): vale se estiver livre para este serviço
  const horaPedida =
    !params.inicio && params.hora && params.data
      ? [...(porDia.get(params.data)?.values() ?? [])].find((s) => formatarHora(s.inicio) === params.hora)
      : undefined
  const escolhido =
    params.inicio && !Number.isNaN(new Date(params.inicio).getTime())
      ? porDia.get(dataSP(params.inicio))?.get(new Date(params.inicio).getTime())
      : horaPedida

  const avisoLimite = limitePacote ? (
    <p className="flex items-start gap-2 text-xs text-zinc-400">
      <Info className="mt-0.5 size-3.5 shrink-0 text-amber-400" aria-hidden />
      <span>
        {equipe ? 'O crédito do cliente' : 'Seu crédito'} vale até {formatarData(limitePacote)}. Datas depois disso
        entram como avulso — e são abatidas automaticamente se o pacote for renovado antes.
      </span>
    </p>
  ) : null

  const navegacaoDatas = (
    <div className="flex items-center gap-2">
      {janelaAnterior ? (
        <Link
          href={link({ de: janelaAnterior, data: undefined, inicio: undefined, com: undefined, hora: undefined })}
          scroll={false}
          aria-label="Datas anteriores"
          className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800 text-zinc-300 hover:border-zinc-700"
        >
          <ChevronLeft className="size-5" aria-hidden />
        </Link>
      ) : (
        <span className="size-10 shrink-0" aria-hidden />
      )}
      <p className="min-w-0 flex-1 text-center text-sm text-zinc-400">
        {formatarDiaMes(de)} a {formatarDiaMes(ate)}
      </p>
      {proximaJanela ? (
        <Link
          href={link({ de: proximaJanela, data: undefined, inicio: undefined, com: undefined, hora: undefined })}
          scroll={false}
          aria-label="Próximas datas"
          className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800 text-zinc-300 hover:border-zinc-700"
        >
          <ChevronRight className="size-5" aria-hidden />
        </Link>
      ) : (
        <span className="size-10 shrink-0" aria-hidden />
      )}
      <SeletorData
        valor={diaSel ?? de}
        base={base}
        min={hoje}
        max={ultimoDia}
        rotulo="Ir para a data"
        extras={{
          ...fixos,
          ...(params.servico ? { servico: params.servico } : {}),
          ...(params.barbeiro ? { barbeiro: params.barbeiro } : {}),
        }}
      />
    </div>
  )

  if (!escolhido) {
    const slotsDia = diaSel ? [...porDia.get(diaSel)!.values()] : []
    return (
      <div className="space-y-5">
        <Resumo>
          {resumoServico}
          {resumoBarbeiro}
        </Resumo>
        {params.inicio && <Aviso>Esse horário acabou de ser ocupado. Escolha outro.</Aviso>}
        {!params.inicio && params.hora && params.data && (
          <Aviso>
            {formatarDataAmigavel(params.data, hoje)} às {params.hora} não está livre para {servico.nome}
            {qualquer ? '' : ` com ${primeiroNome(nomeBarbeiro(params.barbeiro!))}`}. Escolha outro horário.
          </Aviso>
        )}
        <Passo numero={3} titulo="Quando?">
          {navegacaoDatas}
          {!dias.length ? (
            <Vazio>
              Nenhum horário livre entre {formatarDiaMes(de)} e {formatarDiaMes(ate)}
              {qualquer ? '' : ' com este barbeiro'}.
              {proximaJanela && (
                <>
                  {' '}
                  <Link href={link({ de: proximaJanela, data: undefined, hora: undefined })} className="text-amber-400 underline">
                    Ver as próximas datas
                  </Link>
                </>
              )}
              {!qualquer && atendem.length > 1 && (
                <>
                  {' '}
                  <Link href={link({ barbeiro: 'qualquer' })} className="text-amber-400 underline">
                    Ver horários de qualquer barbeiro
                  </Link>
                </>
              )}
            </Vazio>
          ) : (
            <div className="space-y-4">
              <ul className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" aria-label="Dias com horários livres">
                {dias.map((d) => {
                  const ativo = d === diaSel
                  return (
                    <li key={d} className="shrink-0">
                      <Link
                        href={link({ data: d, de, inicio: undefined, com: undefined, hora: undefined })}
                        scroll={false}
                        aria-current={ativo ? 'date' : undefined}
                        className={`flex w-16 flex-col items-center rounded-xl border px-2 py-2 transition ${
                          ativo
                            ? 'border-amber-500 bg-amber-500 text-zinc-950'
                            : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        <span className="text-xs capitalize">{d === hoje ? 'hoje' : formatarDiaSemana(d)}</span>
                        <span className="text-base font-semibold">{formatarDiaMes(d)}</span>
                        <span className={`text-[10px] ${ativo ? 'text-zinc-900/70' : 'text-zinc-500'}`}>
                          {porDia.get(d)!.size} livres
                        </span>
                      </Link>
                    </li>
                  )
                })}
              </ul>
              {avisoLimite}
              <div>
                <p className="mb-2 text-sm text-zinc-400 first-letter:uppercase">{formatarDataAmigavel(diaSel!, hoje)}</p>
                <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {slotsDia.map((s) => (
                    <li key={s.inicio}>
                      <Link
                        href={link({ data: diaSel, de, inicio: s.inicio, com: undefined, hora: undefined })}
                        className="flex flex-col items-center rounded-xl border border-zinc-800 bg-zinc-900 py-3 font-semibold tabular-nums transition hover:border-amber-500/60 active:scale-95"
                      >
                        {formatarHora(s.inicio)}
                        {qualquer && (
                          <span className="text-[10px] font-normal text-zinc-500">
                            {s.barbeiros.length > 1 ? `${s.barbeiros.length} livres` : primeiroNome(nomeBarbeiro(s.barbeiros[0]))}
                          </span>
                        )}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </Passo>
      </div>
    )
  }

  const dataEscolhida = dataSP(escolhido.inicio)
  const resumoQuando = (
    <ItemResumo
      icone={<CalendarDays className="size-4" aria-hidden />}
      rotulo="Quando"
      valor={`${formatarDataAmigavel(dataEscolhida, hoje)} às ${formatarHora(escolhido.inicio)}`}
      detalhe={`${formatarHora(escolhido.inicio)} – ${formatarHora(escolhido.fim)}`}
      trocar={link({ inicio: undefined, com: undefined, hora: undefined })}
    />
  )

  // --- 4. Desempate: os dois estão livres ------------------------------------------------
  let barbeiroFinal: string | null
  let automatico = false
  if (!qualquer) {
    barbeiroFinal = params.barbeiro!
  } else if (escolhido.barbeiros.length === 1) {
    barbeiroFinal = escolhido.barbeiros[0]
    automatico = true
  } else if (params.com && escolhido.barbeiros.includes(params.com)) {
    barbeiroFinal = params.com
  } else if (params.com === 'qualquer') {
    barbeiroFinal = null
  } else {
    return (
      <div className="space-y-5">
        <Resumo>
          {resumoServico}
          {resumoQuando}
        </Resumo>
        <Passo numero={4} titulo="Os dois barbeiros estão livres neste horário. Com quem você prefere?">
          <ul className="space-y-2">
            {escolhido.barbeiros.map((id) => (
              <li key={id}>
                <OpcaoLink
                  href={link({ com: id })}
                  icone={<Iniciais nome={nomeBarbeiro(id)} />}
                  titulo={nomeBarbeiro(id)}
                />
              </li>
            ))}
            <li>
              <OpcaoLink
                href={link({ com: 'qualquer' })}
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

  // --- 5. Confirmação ----------------------------------------------------------------
  const creditosNaData = creditos.filter((c) => !c.pacote.data_vencimento || c.pacote.data_vencimento >= dataEscolhida)
  const restamNaData = creditosNaData.reduce((n, c) => n + c.livres, 0)
  const opcaoPacote: OpcaoPagamento | null = creditosNaData.length
    ? {
        modo: 'pacote',
        titulo: 'Usar crédito do pacote',
        descricao: `${creditosNaData[0].pacote.nome} — ${restamNaData === 1 ? 'resta 1' : `restam ${restamNaData}`}; ficará reservado até o atendimento`,
      }
    : null
  const opcaoAvulso: OpcaoPagamento = {
    modo: 'avulso',
    titulo: `Avulso — ${formatarMoeda(servico.preco_avulso_centavos)}`,
    descricao: 'Pagamento na barbearia',
  }
  // Cliente: crédito sempre que houver (nunca cobra avulso por engano). Equipe: escolhe.
  const opcoes = opcaoPacote ? (equipe ? [opcaoPacote, opcaoAvulso] : [opcaoPacote]) : [opcaoAvulso]

  return (
    <div className="space-y-5">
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
              trocar={
                qualquer && !automatico
                  ? link({ com: undefined })
                  : link({ barbeiro: undefined, inicio: undefined, com: undefined, hora: undefined })
              }
            />
          </Resumo>
          {opcaoPacote === null && (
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
          <ConfirmarAgendamento
            serviceId={servico.id}
            inicio={escolhido.inicio}
            barberId={barbeiroFinal}
            clientId={equipe ? clienteId : undefined}
            opcoes={opcoes}
            equipe={equipe}
          />
        </div>
      </Passo>
    </div>
  )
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
  trocar,
}: {
  icone: ReactNode
  rotulo: string
  valor: string
  detalhe?: string
  trocar?: string
}) {
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <span className="text-amber-400">{icone}</span>
      <div className="min-w-0 flex-1">
        <dt className="text-xs text-zinc-500">{rotulo}</dt>
        <dd className="font-medium first-letter:uppercase">{valor}</dd>
        {detalhe && <dd className="text-xs text-zinc-400">{detalhe}</dd>}
      </div>
      {trocar && (
        <Link href={trocar} className="shrink-0 rounded-lg px-2 py-1 text-sm text-amber-400 hover:bg-zinc-800">
          Trocar
        </Link>
      )}
    </div>
  )
}

function OpcaoLink({
  href,
  icone,
  titulo,
  descricao,
  destaque,
}: {
  href: string
  icone: ReactNode
  titulo: string
  descricao?: string
  destaque?: boolean
}) {
  return (
    <Link
      href={href}
      className={`flex items-center gap-3 rounded-2xl border px-4 py-4 transition active:scale-[0.99] ${
        destaque ? 'border-amber-500/40 bg-amber-500/5 hover:border-amber-500/70' : 'border-zinc-800 bg-zinc-900/60 hover:border-zinc-700'
      }`}
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-amber-400">{icone}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{titulo}</span>
        {descricao && <span className="block text-xs text-zinc-500">{descricao}</span>}
      </span>
      <ChevronRight className="size-4 text-zinc-600" aria-hidden />
    </Link>
  )
}

function Iniciais({ nome }: { nome: string }) {
  const partes = nome.replace(/\(.*?\)/g, '').trim().split(/\s+/)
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
