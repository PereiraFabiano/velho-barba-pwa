import type { Tables } from '@/types/database'

export type ItemCaderneta = Pick<
  Tables<'tab_entries'>,
  | 'id'
  | 'tipo'
  | 'descricao'
  | 'quantidade'
  | 'valor_total_centavos'
  | 'valor_abatido_centavos'
  | 'data_hora'
  | 'appointment_id'
>

type Valores = Pick<ItemCaderneta, 'valor_total_centavos' | 'valor_abatido_centavos'>

/** Quanto ainda falta pagar de um item (pagamentos parciais abatem do mais antigo para o mais novo). */
export function saldoDoItem(item: Valores) {
  return item.valor_total_centavos - item.valor_abatido_centavos
}

export function totalDaCaderneta(itens: Valores[]) {
  return itens.reduce((s, i) => s + saldoDoItem(i), 0)
}
