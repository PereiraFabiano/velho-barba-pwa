'use server'

import { createClient } from '@/lib/supabase/server'
import { mensagemRpc } from '@/lib/erros'
import {
  alternarProdutoSchema,
  idSchema,
  produtoSchema,
  venderProdutosSchema,
  type ProdutoInput,
  type VenderProdutosInput,
} from '@/lib/validation/caderneta'

// Catálogo: escrita direta em products, só admin (policy products_admin_write).
// Venda: RPC vender_produtos (equipe), que grava a venda e os itens numa só transação.
// As telas leem pelo navegador: quem chama atualiza com recarregarAtivas().

export type ResultadoProduto = { ok: true; mensagem: string } | { ok: false; mensagem: string }

const SO_ADMIN = 'Somente o administrador altera produtos.'

function falha(error: { code?: string; message: string }, contexto: string): ResultadoProduto {
  if (error.code === '23505') {
    return { ok: false, mensagem: 'Já existe um produto com esse nome (talvez esteja inativo na lista).' }
  }
  if (error.code === '42501') return { ok: false, mensagem: SO_ADMIN }
  return { ok: false, mensagem: mensagemRpc(error, contexto) }
}

export async function salvarProdutoAction(input: ProdutoInput): Promise<ResultadoProduto> {
  const parsed = produtoSchema.safeParse(input)
  if (!parsed.success) return { ok: false, mensagem: parsed.error.issues[0]?.message ?? 'Dados inválidos.' }

  const { id, nome, categoria, preco } = parsed.data
  const linha = { nome, categoria, preco_centavos: preco }
  const supabase = await createClient()
  const { data, error } = id
    ? await supabase.from('products').update(linha).eq('id', id).select('id').maybeSingle()
    : await supabase.from('products').insert(linha).select('id').maybeSingle()
  if (error) return falha(error, 'salvar_produto')
  // RLS filtra o update em silêncio: nenhuma linha = sem permissão (ou produto já excluído)
  if (!data) return { ok: false, mensagem: 'Produto não encontrado ou sem permissão.' }
  return { ok: true, mensagem: id ? 'Produto atualizado.' : 'Produto criado.' }
}

export async function alternarProdutoAction(input: { id: string; ativo: boolean }): Promise<ResultadoProduto> {
  const parsed = alternarProdutoSchema.safeParse(input)
  if (!parsed.success) return { ok: false, mensagem: 'Dados inválidos.' }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('products')
    .update({ ativo: parsed.data.ativo })
    .eq('id', parsed.data.id)
    .select('id')
    .maybeSingle()
  if (error) return falha(error, 'alternar_produto')
  if (!data) return { ok: false, mensagem: SO_ADMIN }
  return { ok: true, mensagem: parsed.data.ativo ? 'Produto ativado.' : 'Produto desativado.' }
}

/** Exclui se nunca foi vendido; senão desativa preservando o histórico (decisão da RPC remover_produto). */
export async function removerProdutoAction(input: { id: string }): Promise<ResultadoProduto> {
  const parsed = idSchema.safeParse(input)
  if (!parsed.success) return { ok: false, mensagem: 'Dados inválidos.' }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('remover_produto', { p_product_id: parsed.data.id })
  if (error) return falha(error, 'remover_produto')
  return {
    ok: true,
    mensagem:
      data === 'excluido' ? 'Produto excluído.' : 'Produto desativado: ele já tinha vendas, e o histórico foi preservado.',
  }
}

/** Venda paga na hora: entra no caixa de hoje. */
export async function venderProdutosAction(input: VenderProdutosInput): Promise<ResultadoProduto> {
  const parsed = venderProdutosSchema.safeParse(input)
  if (!parsed.success) return { ok: false, mensagem: parsed.error.issues[0]?.message ?? 'Dados inválidos.' }

  const d = parsed.data
  const supabase = await createClient()
  const { error } = await supabase.rpc('vender_produtos', {
    p_itens: d.itens.map((i) => ({
      product_id: i.product_id,
      quantidade: i.quantidade,
      valor_unitario_centavos: i.valor,
    })),
    p_forma_pagamento: d.forma_pagamento,
    p_request_id: d.request_id,
    p_client_id: d.client_id,
    p_desconto_centavos: d.desconto,
  })
  if (error) return { ok: false, mensagem: mensagemRpc(error, 'vender_produtos') }
  return { ok: true, mensagem: 'Venda registrada no caixa.' }
}
