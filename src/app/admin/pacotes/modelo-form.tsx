'use client'

import Link from 'next/link'
import { useActionState, useState, useTransition } from 'react'
import { CalendarClock, Infinity as InfinityIcon } from 'lucide-react'
import { salvarModeloAction } from '@/lib/actions/pacotes'
import type { FormState } from '@/lib/validation/auth'
import { Aviso } from '@/components/ui/form'
import {
  BotaoPrincipal,
  ErroCampo,
  QuantidadesServicos,
  Rotulo,
  Segmentado,
  classeInput,
  enviarSemReset,
  paraItens,
  resumoItens,
  type Quantidades,
  type ServicoOpcao,
} from '@/components/admin/controles'
import { centavosParaReais, formatarMoeda, reaisParaCentavos } from '@/lib/format'

export type ModeloInicial = {
  id: string
  nome: string
  descricao: string | null
  preco_centavos: number
  tem_validade: boolean
  validade_dias: number | null
  itens: Quantidades
}

export function ModeloForm({ servicos, inicial }: { servicos: ServicoOpcao[]; inicial?: ModeloInicial }) {
  const [state, action, pendente] = useActionState<FormState, FormData>(salvarModeloAction, {})
  const [, startTransition] = useTransition()
  const [nome, setNome] = useState(inicial?.nome ?? '')
  const [itens, setItens] = useState<Quantidades>(inicial?.itens ?? {})
  const [comPrazo, setComPrazo] = useState(inicial?.tem_validade ?? false)
  const [preco, setPreco] = useState(inicial ? centavosParaReais(inicial.preco_centavos) : '')

  const sugestaoNome = resumoItens(itens, servicos)
  const somaAvulso = servicos.reduce((t, s) => t + (s.preco_avulso_centavos ?? 0) * (itens[s.id] ?? 0), 0)
  const precoCentavos = reaisParaCentavos(preco)
  const e = state.erros

  return (
    <form onSubmit={enviarSemReset(action, startTransition)} className="space-y-6" noValidate>
      {inicial && <input type="hidden" name="id" value={inicial.id} />}
      <input type="hidden" name="itens" value={JSON.stringify(paraItens(itens))} />
      <input type="hidden" name="com_prazo" value={comPrazo ? '1' : '0'} />
      <input type="hidden" name="nome" value={nome.trim() || sugestaoNome} />

      {state.mensagem && <Aviso>{state.mensagem}</Aviso>}

      <section className="space-y-2">
        <Rotulo>Serviços incluídos</Rotulo>
        <QuantidadesServicos servicos={servicos} valores={itens} onChange={setItens} erro={e?.itens?.[0]} />
      </section>

      <div className="space-y-1.5">
        <Rotulo htmlFor="nome">Nome do pacote</Rotulo>
        <input
          id="nome"
          className={classeInput}
          value={nome}
          onChange={(ev) => setNome(ev.target.value)}
          placeholder={sugestaoNome || 'Ex.: Padrão: 3 Barbas + 1 Cabelo e Barba'}
          maxLength={120}
        />
        {!nome && sugestaoNome && (
          <p className="text-xs text-zinc-500">Em branco, o nome será &quot;{sugestaoNome}&quot;.</p>
        )}
        <ErroCampo erro={e?.nome} />
      </div>

      <div className="space-y-1.5">
        <Rotulo htmlFor="preco">Preço (R$)</Rotulo>
        <input
          id="preco"
          name="preco"
          inputMode="decimal"
          className={`${classeInput} text-lg font-semibold`}
          value={preco}
          onChange={(ev) => setPreco(ev.target.value)}
          placeholder="0,00"
          autoComplete="off"
        />
        {somaAvulso > 0 && (
          <p className="text-xs text-zinc-500">
            Avulso sairia {formatarMoeda(somaAvulso)}
            {precoCentavos !== null && precoCentavos > 0 && precoCentavos < somaAvulso && (
              <span className="text-emerald-400">
                {' '}
                · cliente economiza {formatarMoeda(somaAvulso - precoCentavos)}
              </span>
            )}
          </p>
        )}
        <ErroCampo erro={e?.preco} />
      </div>

      <section className="space-y-3">
        <Rotulo>Regra de validade</Rotulo>
        <Segmentado
          rotulo="Regra de validade"
          valor={comPrazo ? 'com' : 'sem'}
          onChange={(v) => setComPrazo(v === 'com')}
          opcoes={[
            {
              valor: 'com',
              titulo: 'Com prazo',
              descricao: 'Prazo de validade (em dias)',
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
          <div className="space-y-1.5">
            <Rotulo htmlFor="validade_dias">Validade (dias após o pagamento)</Rotulo>
            <input
              id="validade_dias"
              name="validade_dias"
              type="number"
              inputMode="numeric"
              min={1}
              max={3650}
              className={classeInput}
              defaultValue={inicial?.validade_dias ?? 30}
            />
            <ErroCampo erro={e?.validade_dias} />
          </div>
        )}
      </section>

      <div className="space-y-1.5">
        <Rotulo htmlFor="descricao">Descrição (opcional)</Rotulo>
        <input
          id="descricao"
          name="descricao"
          className={classeInput}
          defaultValue={inicial?.descricao ?? ''}
          maxLength={300}
          placeholder="Ex.: Mais vendido"
        />
        <ErroCampo erro={e?.descricao} />
      </div>

      {inicial && (
        <p className="text-xs text-zinc-500">
          Alterações valem só para as próximas vendas. Pacotes já vendidos não mudam.
        </p>
      )}

      <div className="space-y-3">
        <BotaoPrincipal pendente={pendente}>{inicial ? 'Salvar alterações' : 'Criar modelo'}</BotaoPrincipal>
        <Link href="/admin/pacotes" className="block py-2 text-center text-sm text-zinc-400 hover:text-zinc-200">
          Cancelar
        </Link>
      </div>
    </form>
  )
}
