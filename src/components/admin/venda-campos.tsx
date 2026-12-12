'use client'

import { useState } from 'react'
import { BookOpen, CalendarClock, ChevronDown, Infinity as InfinityIcon, LayoutTemplate, PencilRuler } from 'lucide-react'
import {
  FORMAS_PAGAMENTO,
  centavosParaReais,
  diasEntre,
  formatarData,
  formatarDias,
  formatarMoeda,
  hojeSP,
  reaisParaCentavos,
  somarDias,
} from '@/lib/format'
import type { FormaPagamento } from '@/types/database'
import type { FormState } from '@/lib/validation/auth'
import {
  ErroCampo,
  QuantidadesServicos,
  Rotulo,
  Segmentado,
  classeInput,
  deItens,
  paraItens,
  resumoItens,
  type Quantidades,
  type ServicoOpcao,
} from './controles'

export type ModeloOpcao = {
  id: string
  nome: string
  preco_centavos: number
  tem_validade: boolean
  validade_dias: number | null
  itens: { service_id: string; quantidade: number }[]
}

type Props = {
  servicos: ServicoOpcao[]
  modelos: ModeloOpcao[]
  erros?: FormState['erros']
  /** Pré-cadastro da caderneta: já abre a seção "já utilizados". */
  migracaoAberta?: boolean
}

const PRAZOS_RAPIDOS = [30, 60, 90]

/**
 * Campos da venda/renovação de pacote (modelo pronto ou personalizado).
 * Envia tudo por inputs (visíveis ou hidden) para a Server Action.
 */
export function VendaCampos({ servicos, modelos, erros, migracaoAberta = false }: Props) {
  const hoje = hojeSP()
  const [modo, setModo] = useState<'modelo' | 'personalizado'>(modelos.length ? 'modelo' : 'personalizado')
  const [templateId, setTemplateId] = useState<string | null>(null)
  const [itens, setItens] = useState<Quantidades>({})
  const [nome, setNome] = useState('')
  const [valor, setValor] = useState('')
  const [forma, setForma] = useState<FormaPagamento>('pix')
  const [dataPgto, setDataPgto] = useState(hoje)
  const [comPrazo, setComPrazo] = useState(false)
  const [dias, setDias] = useState(30)
  const [migracao, setMigracao] = useState(migracaoAberta)
  const [usados, setUsados] = useState<Quantidades>({})

  const modelo = modelos.find((m) => m.id === templateId) ?? null
  const itensPacote: Quantidades = modo === 'modelo' ? deItens(modelo?.itens ?? []) : itens
  const servicosPacote = servicos.filter((s) => (itensPacote[s.id] ?? 0) > 0)
  const nomeAuto = resumoItens(itens, servicos)
  const nomeFinal = nome.trim() || nomeAuto
  const dataVenc = somarDias(dataPgto, Math.max(dias, 0))
  const usadosValidos = paraItens(
    Object.fromEntries(servicosPacote.map((s) => [s.id, Math.min(usados[s.id] ?? 0, itensPacote[s.id])])),
  )
  const somaAvulso = servicos.reduce((t, s) => t + (s.preco_avulso_centavos ?? 0) * (itens[s.id] ?? 0), 0)

  function escolherModelo(m: ModeloOpcao) {
    setTemplateId(m.id)
    setValor(centavosParaReais(m.preco_centavos))
    setComPrazo(m.tem_validade)
    if (m.validade_dias) setDias(m.validade_dias)
  }

  return (
    <div className="space-y-6">
      <input type="hidden" name="modo" value={modo} />
      <input type="hidden" name="template_id" value={modo === 'modelo' ? (templateId ?? '') : ''} />
      <input type="hidden" name="nome_pacote" value={modo === 'personalizado' ? nomeFinal : ''} />
      <input type="hidden" name="itens" value={modo === 'personalizado' ? JSON.stringify(paraItens(itens)) : ''} />
      <input type="hidden" name="forma_pagamento" value={forma} />
      <input type="hidden" name="com_prazo" value={comPrazo ? '1' : '0'} />
      <input type="hidden" name="data_vencimento" value={comPrazo ? dataVenc : ''} />
      <input type="hidden" name="usados" value={migracao && usadosValidos.length ? JSON.stringify(usadosValidos) : ''} />

      {/* 1. Tipo de pacote */}
      <section className="space-y-3">
        <Segmentado
          rotulo="Tipo de pacote"
          valor={modo}
          onChange={setModo}
          opcoes={[
            { valor: 'modelo', titulo: 'Modelo pronto', icone: <LayoutTemplate className="size-4" aria-hidden /> },
            { valor: 'personalizado', titulo: 'Personalizado', icone: <PencilRuler className="size-4" aria-hidden /> },
          ]}
        />

        {modo === 'modelo' ? (
          modelos.length ? (
            <div role="radiogroup" aria-label="Modelos de pacote" className="space-y-2">
              {modelos.map((m) => {
                const ativo = m.id === templateId
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="radio"
                    aria-checked={ativo}
                    onClick={() => escolherModelo(m)}
                    className={`block w-full rounded-xl border px-4 py-3 text-left transition active:scale-[0.99] ${
                      ativo ? 'border-amber-500 bg-amber-500/10' : 'border-zinc-800 bg-zinc-900'
                    }`}
                  >
                    <span className="flex items-start justify-between gap-3">
                      <span className="font-medium">{m.nome}</span>
                      <span className="shrink-0 font-semibold text-amber-400">{formatarMoeda(m.preco_centavos)}</span>
                    </span>
                    <span className="mt-1 block text-xs text-zinc-500">
                      {resumoItens(deItens(m.itens), servicos)} ·{' '}
                      {m.tem_validade && m.validade_dias ? `${formatarDias(m.validade_dias)}` : 'sem prazo'}
                    </span>
                  </button>
                )
              })}
              <ErroCampo erro={erros?.template_id} />
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-zinc-800 p-4 text-sm text-zinc-500">
              Nenhum modelo ativo. Use &quot;Personalizado&quot; ou crie modelos em Pacotes.
            </p>
          )
        ) : (
          <div className="space-y-3">
            <QuantidadesServicos
              servicos={servicos}
              valores={itens}
              onChange={setItens}
              erro={erros?.itens?.[0]}
            />
            <div className="space-y-1.5">
              <Rotulo htmlFor="nome_pacote_visivel">Nome do pacote</Rotulo>
              <input
                id="nome_pacote_visivel"
                className={classeInput}
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                placeholder={nomeAuto || 'Ex.: 4 Barbas'}
                maxLength={120}
              />
              <p className="text-xs text-zinc-500">Deixe em branco para usar o resumo dos serviços.</p>
              <ErroCampo erro={erros?.nome_pacote} />
            </div>
          </div>
        )}
      </section>

      {/* 2. Pagamento */}
      <section className="space-y-4">
        <div className="space-y-1.5">
          <Rotulo htmlFor="valor">Valor pago (R$)</Rotulo>
          <input
            id="valor"
            name="valor"
            inputMode="decimal"
            className={`${classeInput} text-lg font-semibold`}
            value={valor}
            onChange={(e) => setValor(e.target.value)}
            placeholder="0,00"
            autoComplete="off"
          />
          {modo === 'personalizado' && somaAvulso > 0 && (
            <button
              type="button"
              onClick={() => setValor(centavosParaReais(somaAvulso))}
              className="text-xs text-amber-400 underline-offset-2 hover:underline"
            >
              Preço avulso somado: {formatarMoeda(somaAvulso)} — usar
            </button>
          )}
          <ErroCampo erro={erros?.valor} />
        </div>

        <div className="space-y-1.5">
          <Rotulo>Forma de pagamento</Rotulo>
          <div role="radiogroup" aria-label="Forma de pagamento" className="grid grid-cols-4 gap-2">
            {(Object.keys(FORMAS_PAGAMENTO) as FormaPagamento[]).map((f) => (
              <button
                key={f}
                type="button"
                role="radio"
                aria-checked={forma === f}
                onClick={() => setForma(f)}
                className={`rounded-xl border px-1 py-3 text-sm font-medium transition active:scale-95 ${
                  forma === f ? 'border-amber-500 bg-amber-500/10 text-amber-300' : 'border-zinc-800 bg-zinc-900 text-zinc-400'
                }`}
              >
                {FORMAS_PAGAMENTO[f]}
              </button>
            ))}
          </div>
          <ErroCampo erro={erros?.forma_pagamento} />
        </div>

        <div className="space-y-1.5">
          <Rotulo htmlFor="data_pagamento">Data do pagamento</Rotulo>
          <input
            id="data_pagamento"
            name="data_pagamento"
            type="date"
            max={hoje}
            className={classeInput}
            value={dataPgto}
            onChange={(e) => e.target.value && setDataPgto(e.target.value)}
          />
          {dataPgto !== hoje && <p className="text-xs text-zinc-500">Data original: {formatarData(dataPgto)}</p>}
          <ErroCampo erro={erros?.data_pagamento} />
        </div>
      </section>

      {/* 3. Validade */}
      <section className="space-y-3">
        <Rotulo>Validade</Rotulo>
        <Segmentado
          rotulo="Validade"
          valor={comPrazo ? 'com' : 'sem'}
          onChange={(v) => setComPrazo(v === 'com')}
          opcoes={[
            {
              valor: 'com',
              titulo: 'Com prazo',
              descricao: 'Vence numa data',
              icone: <CalendarClock className="size-4" aria-hidden />,
            },
            {
              valor: 'sem',
              titulo: 'Sem prazo',
              descricao: 'Encerra ao usar todos os créditos',
              icone: <InfinityIcon className="size-4" aria-hidden />,
            },
          ]}
        />
        {comPrazo && (
          <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3">
            <div className="flex gap-2">
              {PRAZOS_RAPIDOS.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDias(d)}
                  className={`flex-1 rounded-lg border px-2 py-2 text-sm transition active:scale-95 ${
                    dias === d ? 'border-amber-500 text-amber-300' : 'border-zinc-800 text-zinc-400'
                  }`}
                >
                  {d} dias
                </button>
              ))}
            </div>
            <label htmlFor="vencimento_visivel" className="block text-xs text-zinc-500">
              Vence em ({formatarDias(Math.max(dias, 0))} após o pagamento)
            </label>
            <input
              id="vencimento_visivel"
              type="date"
              min={dataPgto}
              className={classeInput}
              value={dataVenc}
              onChange={(e) => e.target.value && setDias(diasEntre(dataPgto, e.target.value))}
            />
            {dataVenc < hoje && (
              <p className="text-xs text-red-400">Esta data já passou: o pacote será registrado como expirado.</p>
            )}
            <ErroCampo erro={erros?.data_vencimento} />
          </div>
        )}
      </section>

      {/* 4. Migração da caderneta */}
      <section className="rounded-xl border border-zinc-800">
        <button
          type="button"
          onClick={() => setMigracao((v) => !v)}
          aria-expanded={migracao}
          className="flex w-full items-center gap-3 px-4 py-3 text-left"
        >
          <BookOpen className="size-5 shrink-0 text-amber-400" aria-hidden />
          <span className="flex-1">
            <span className="block font-medium">Já usou algum serviço na caderneta?</span>
            <span className="block text-xs text-zinc-500">Lança o que foi consumido no papel antes do app</span>
          </span>
          <ChevronDown className={`size-5 text-zinc-500 transition ${migracao ? 'rotate-180' : ''}`} aria-hidden />
        </button>
        {migracao && (
          <div className="space-y-2 border-t border-zinc-800 p-3">
            {servicosPacote.length ? (
              <QuantidadesServicos
                servicos={servicosPacote}
                valores={usados}
                onChange={setUsados}
                maximos={itensPacote}
                rotuloVazio="Nenhum usado"
                erro={erros?.usados?.[0]}
              />
            ) : (
              <p className="text-sm text-zinc-500">Escolha o pacote primeiro.</p>
            )}
          </div>
        )}
      </section>

      <ResumoVenda
        valorCentavos={reaisParaCentavos(valor)}
        nome={modo === 'modelo' ? (modelo?.nome ?? null) : nomeFinal || null}
        vencimento={comPrazo ? dataVenc : null}
      />
    </div>
  )
}

function ResumoVenda({
  valorCentavos,
  nome,
  vencimento,
}: {
  valorCentavos: number | null
  nome: string | null
  vencimento: string | null
}) {
  if (!nome) return null
  return (
    <div className="rounded-xl bg-zinc-900 px-4 py-3 text-sm">
      <p className="font-medium">{nome}</p>
      <p className="text-zinc-400">
        {valorCentavos !== null ? formatarMoeda(valorCentavos) : 'Valor não informado'} ·{' '}
        {vencimento ? `vence em ${formatarData(vencimento)}` : 'sem prazo'}
      </p>
    </div>
  )
}
