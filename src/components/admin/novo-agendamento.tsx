'use client'

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { DIAS_VISIVEIS_AGENDA, dataDaUrl } from '@/lib/agenda'
import { useConsulta } from '@/lib/cache-consultas'
import {
  consultaBarbeiros,
  consultaClientes,
  consultaPacotesAgendaveis,
  consultaServicos,
  filtrarClientes,
} from '@/lib/consultas-equipe'
import { formatarTelefone, hojeSP, somarDias } from '@/lib/format'
import { AssistenteAgendamento, type ClienteAssistente } from '@/components/agenda/assistente'
import { EsqueletoLista, FalhaConsulta } from '@/components/admin/estado-consulta'
import { CampoBuscaCliente, MAX_VISIVEIS, RestoDaLista } from '@/components/admin/lista-clientes'

/**
 * Agendamento manual da equipe: o mesmo assistente do cliente, com a escolha do cliente antes.
 * Clientes, serviços e barbeiros vêm do cache da área da equipe; os créditos são buscados ao escolher o cliente,
 * sem travar a troca de passo. Dia, barbeiro e hora podem vir do toque num espaço livre da agenda.
 */
export function NovoAgendamento() {
  const sp = useSearchParams()
  const [cliente, setCliente] = useState<ClienteAssistente | null>(null)
  const servicos = useConsulta(consultaServicos)
  const barbeiros = useConsulta(consultaBarbeiros)
  const pacotes = useConsulta(cliente ? consultaPacotesAgendaveis(cliente.id) : null)

  if (!servicos.dados || !barbeiros.dados) {
    if (servicos.erro || barbeiros.erro) {
      return <FalhaConsulta aoTentar={() => [servicos, barbeiros].filter((c) => c.erro).forEach((c) => c.tentarDeNovo())} />
    }
    return <EsqueletoLista />
  }

  const hoje = hojeSP()
  const preDia = dataDaUrl(sp.get('data'), '') || null
  const preBarbeiro = sp.get('barbeiro')
  const preHora = sp.get('hora')

  return (
    <AssistenteAgendamento
      // Outro horário tocado na agenda = outro agendamento
      key={`${preDia}|${preBarbeiro}|${preHora}`}
      servicos={servicos.dados}
      barbeiros={barbeiros.dados}
      pacotes={pacotes.dados}
      hoje={hoje}
      ultimoDia={somarDias(hoje, DIAS_VISIVEIS_AGENDA)}
      equipe={{
        cliente,
        aoMudarCliente: setCliente,
        Seletor: SeletorCliente,
        erroPacotes: pacotes.erro,
        aoTentarPacotes: pacotes.tentarDeNovo,
        preDia,
        preBarbeiro,
        preHora,
      }}
    />
  )
}

function SeletorCliente({ aoEscolher }: { aoEscolher: (c: ClienteAssistente) => void }) {
  const [q, setQ] = useState('')
  const consulta = useConsulta(consultaClientes)
  const clientes = filtrarClientes(consulta.dados ?? [], q)

  return (
    <div className="space-y-3">
      <CampoBuscaCliente valor={q} aoMudar={setQ} />
      {consulta.erro && <FalhaConsulta desatualizado={Boolean(consulta.dados)} aoTentar={consulta.tentarDeNovo} />}
      {!consulta.dados ? (
        !consulta.erro && <EsqueletoLista texto="Carregando clientes" />
      ) : clientes.length ? (
        <ul className="divide-y divide-zinc-800 overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/60">
          {clientes.slice(0, MAX_VISIVEIS).map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => aoEscolher({ id: c.id, nome_completo: c.nome_completo, telefone: c.telefone })}
                className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition hover:bg-zinc-800/50 active:bg-zinc-800"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{c.nome_completo}</span>
                  <span className="block text-xs text-zinc-500">{formatarTelefone(c.telefone) || 'Sem telefone'}</span>
                </span>
                <ChevronRight className="size-4 text-zinc-600" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-2xl border border-dashed border-zinc-800 p-6 text-center text-sm text-zinc-500">
          {q ? `Nenhum cliente encontrado para "${q}".` : 'Nenhum cliente cadastrado.'}{' '}
          <Link href="/admin/clientes/novo" className="text-amber-400 underline">
            Cadastrar cliente
          </Link>
        </p>
      )}
      <RestoDaLista total={clientes.length} />
    </div>
  )
}
