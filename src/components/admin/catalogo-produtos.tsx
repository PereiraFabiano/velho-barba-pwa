'use client'

import { useState } from 'react'
import { Beer, Loader2, Pencil, Plus, ShoppingBag, Trash2 } from 'lucide-react'
import { alternarProdutoAction, removerProdutoAction, salvarProdutoAction } from '@/lib/actions/produtos'
import { useConsulta } from '@/lib/cache-consultas'
import { useOnline } from '@/lib/conexao'
import { consultaProdutos } from '@/lib/consultas-equipe'
import { useEnvio } from '@/lib/envio'
import { centavosParaReais, formatarMoeda } from '@/lib/format'
import type { CategoriaProduto } from '@/types/database'
import { classeInput, Rotulo, Segmentado } from '@/components/admin/controles'
import { EsqueletoLista, FalhaConsulta } from '@/components/admin/estado-consulta'
import { BotaoProdutos, CATEGORIAS } from '@/components/admin/lancar-produtos'
import { usePerfilEquipe } from '@/components/admin/perfil-equipe'
import { Aviso } from '@/components/ui/form'
import { Folha } from '@/components/ui/folha'

type Produto = { id: string; nome: string; categoria: CategoriaProduto; preco_centavos: number; ativo: boolean }

/** Catálogo de produtos e bebidas: a equipe consulta e vende; só o admin cadastra, edita, desativa e exclui. */
export function CatalogoProdutos() {
  const { admin } = usePerfilEquipe()
  const consulta = useConsulta(consultaProdutos)
  const [editando, setEditando] = useState<Produto | 'novo' | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const produtos = consulta.dados ?? []

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Produtos e bebidas</h1>
          <p className="text-sm text-zinc-500">
            {admin ? 'Itens vendidos no balcão e na caderneta.' : 'Tabela de preços (só o administrador altera).'}
          </p>
        </div>
        {admin && (
          <button
            type="button"
            onClick={() => {
              setAviso(null)
              setEditando('novo')
            }}
            className="flex shrink-0 items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2.5 font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-95"
          >
            <Plus className="size-4" aria-hidden />
            Novo
          </button>
        )}
      </div>

      <BotaoProdutos className="flex w-full items-center justify-center gap-2 rounded-xl border border-amber-500/50 px-4 py-3.5 font-semibold text-amber-300 transition hover:bg-amber-500/10 active:scale-[0.99]">
        <ShoppingBag className="size-5" aria-hidden />
        Vender produto / bebida
      </BotaoProdutos>

      {aviso && <Aviso tipo="sucesso">{aviso}</Aviso>}
      {consulta.erro && <FalhaConsulta desatualizado={Boolean(consulta.dados)} aoTentar={consulta.tentarDeNovo} />}

      {!consulta.dados ? (
        !consulta.erro && <EsqueletoLista texto="Carregando produtos" />
      ) : !produtos.length ? (
        <p className="rounded-2xl border border-dashed border-zinc-800 p-6 text-center text-sm text-zinc-500">
          Nenhum produto cadastrado.
          {admin && ' Toque em "Novo" para cadastrar (ex.: Pasta para cabelo, Shampoo, Cerveja, Água).'}
        </p>
      ) : (
        CATEGORIAS.map(({ valor: categoria, titulo }) => {
          const lista = produtos.filter((p) => p.categoria === categoria)
          if (!lista.length) return null
          return (
            <section key={categoria} className="space-y-2">
              <h2 className="text-sm font-medium text-zinc-300">{titulo}</h2>
              <ul className="space-y-2">
                {lista.map((p) => (
                  <li
                    key={p.id}
                    className={`flex items-center gap-3 rounded-2xl border p-4 ${
                      p.ativo ? 'border-zinc-800 bg-zinc-900/60' : 'border-zinc-900 bg-zinc-950 opacity-60'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{p.nome}</p>
                      <p className="text-sm">
                        <span className="font-semibold text-amber-400">{formatarMoeda(p.preco_centavos)}</span>
                        {!p.ativo && <span className="ml-2 text-xs text-zinc-500">inativo</span>}
                      </p>
                    </div>
                    {admin && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setAviso(null)
                            setEditando(p)
                          }}
                          aria-label={`Editar ${p.nome}`}
                          className="rounded-lg border border-zinc-800 p-2.5 text-zinc-300 transition hover:border-zinc-700"
                        >
                          <Pencil className="size-4" aria-hidden />
                        </button>
                        <AlternarProduto produto={p} />
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )
        })
      )}

      {editando && (
        <EditarProduto
          produto={editando === 'novo' ? null : editando}
          aoFechar={() => setEditando(null)}
          aoConcluir={(mensagem) => {
            setAviso(mensagem)
            setEditando(null)
          }}
        />
      )}
    </div>
  )
}

function AlternarProduto({ produto }: { produto: Produto }) {
  const { enviar, pendente, erro } = useEnvio()
  const online = useOnline()
  // Acende na hora; volta se o servidor recusar
  const ativo = pendente ? !produto.ativo : produto.ativo
  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        role="switch"
        aria-checked={ativo}
        aria-label={`${produto.ativo ? 'Desativar' : 'Ativar'} ${produto.nome}`}
        disabled={pendente || !online}
        onClick={() => enviar({ id: produto.id, ativo: !produto.ativo }, alternarProdutoAction)}
        className={`relative h-8 w-14 shrink-0 rounded-full transition disabled:opacity-60 ${
          ativo ? 'bg-amber-500' : 'bg-zinc-700'
        }`}
      >
        <span
          className={`absolute top-1 size-6 rounded-full bg-white shadow transition-all ${ativo ? 'left-7' : 'left-1'}`}
        />
      </button>
      {erro && <span className="text-xs text-red-400">{erro}</span>}
    </div>
  )
}

function EditarProduto({
  produto,
  aoFechar,
  aoConcluir,
}: {
  produto: Produto | null
  aoFechar: () => void
  aoConcluir: (mensagem: string) => void
}) {
  const [nome, setNome] = useState(produto?.nome ?? '')
  const [categoria, setCategoria] = useState<CategoriaProduto>(produto?.categoria ?? 'bebida')
  const [preco, setPreco] = useState(produto ? centavosParaReais(produto.preco_centavos) : '')
  const [removendo, setRemovendo] = useState(false)
  const { enviar, pendente, erro } = useEnvio()
  const online = useOnline()

  return (
    <Folha titulo={produto ? 'Editar produto' : 'Novo produto'} aoFechar={aoFechar} travado={pendente}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          enviar({ ...(produto ? { id: produto.id } : {}), nome, categoria, preco }, salvarProdutoAction, (r) =>
            aoConcluir(r.mensagem),
          )
        }}
        className="space-y-4"
        noValidate
      >
        <div className="space-y-1.5">
          <Rotulo htmlFor="produto-nome">Nome</Rotulo>
          <input
            id="produto-nome"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            maxLength={80}
            autoComplete="off"
            placeholder="Ex.: Cerveja long neck"
            className={classeInput}
          />
        </div>
        <Segmentado
          rotulo="Categoria"
          valor={categoria}
          onChange={setCategoria}
          opcoes={[
            { valor: 'bebida', titulo: 'Bebida', icone: <Beer className="size-4" aria-hidden /> },
            { valor: 'produto', titulo: 'Produto', icone: <ShoppingBag className="size-4" aria-hidden /> },
          ]}
        />
        <div className="space-y-1.5">
          <Rotulo htmlFor="produto-preco">Preço (R$)</Rotulo>
          <input
            id="produto-preco"
            value={preco}
            onChange={(e) => setPreco(e.target.value)}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0,00"
            className={classeInput}
          />
          <p className="text-xs text-zinc-500">Vale para os próximos lançamentos; o que já foi vendido não muda.</p>
        </div>
        {erro && <Aviso>{erro}</Aviso>}
        <button
          type="submit"
          disabled={pendente || !online}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3.5 font-semibold text-zinc-950 transition active:scale-[0.99] disabled:opacity-60"
        >
          {pendente && !removendo && <Loader2 className="size-4 animate-spin" aria-hidden />}
          {produto ? 'Salvar alterações' : 'Criar produto'}
        </button>
      </form>

      {produto &&
        (removendo ? (
          <div className="space-y-3 rounded-xl border border-red-500/30 bg-red-500/5 p-4">
            <p className="text-sm text-zinc-300">
              Se <strong>{produto.nome}</strong> nunca foi vendido, será excluído. Se já tem vendas ou lançamentos na
              caderneta, será só desativado, para preservar o histórico.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => enviar({ id: produto.id }, removerProdutoAction, (r) => aoConcluir(r.mensagem))}
                disabled={pendente || !online}
                className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-red-500 px-3 py-2.5 text-sm font-semibold text-white transition active:scale-95 disabled:opacity-60"
              >
                {pendente && <Loader2 className="size-4 animate-spin" aria-hidden />}
                Confirmar
              </button>
              <button
                type="button"
                onClick={() => setRemovendo(false)}
                disabled={pendente}
                className="flex-1 rounded-lg border border-zinc-700 px-3 py-2.5 text-sm text-zinc-300"
              >
                Voltar
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setRemovendo(true)}
            disabled={pendente}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-800 px-4 py-3 text-sm text-zinc-300 transition hover:border-red-500/50 hover:text-red-300"
          >
            <Trash2 className="size-4" aria-hidden />
            Excluir produto
          </button>
        ))}
    </Folha>
  )
}
