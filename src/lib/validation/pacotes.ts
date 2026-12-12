import { z } from 'zod'
import { hojeSP, reaisParaCentavos } from '@/lib/format'
import { telefoneSchema } from '@/lib/validation/auth'

/** Campo de formulário vazio ("") vira undefined antes de validar. */
function opcional<T extends z.ZodType>(schema: T) {
  return z.preprocess((v) => (v === '' || v === null ? undefined : v), schema.optional())
}

/** Campo hidden com JSON (listas dinâmicas montadas no client). */
function json<T extends z.ZodType>(schema: T) {
  return z
    .string()
    .transform((texto, ctx) => {
      try {
        return JSON.parse(texto) as unknown
      } catch {
        ctx.addIssue({ code: 'custom', message: 'Dados inválidos.' })
        return z.NEVER
      }
    })
    .pipe(schema)
}

const id = z.guid('Identificador inválido.')
const dataISO = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida.')
const simNao = z.enum(['0', '1']).transform((v) => v === '1')

const dinheiro = z
  .string()
  .trim()
  .min(1, 'Informe o valor.')
  .transform((v, ctx) => {
    const centavos = reaisParaCentavos(v)
    if (centavos === null || centavos > 10_000_000) {
      ctx.addIssue({ code: 'custom', message: 'Valor inválido.' })
      return z.NEVER
    }
    return centavos
  })

const item = z.object({
  service_id: id,
  quantidade: z.number().int().min(1, 'Quantidade mínima: 1.').max(99, 'Quantidade máxima: 99.'),
})

const itens = json(
  z
    .array(item)
    .min(1, 'Adicione ao menos um serviço.')
    .max(20)
    .refine((l) => new Set(l.map((i) => i.service_id)).size === l.length, 'Serviço repetido na lista.'),
)

const usados = json(
  z.array(z.object({ service_id: id, quantidade: z.number().int().min(0).max(99) })).max(20),
)

// --- Modelos de pacote ---------------------------------------------------------
export const modeloSchema = z
  .object({
    id: opcional(id),
    nome: z.string().trim().min(2, 'Informe o nome do pacote.').max(120, 'Nome muito longo.'),
    descricao: opcional(z.string().trim().max(300, 'Descrição muito longa.')),
    preco: dinheiro,
    com_prazo: simNao,
    validade_dias: opcional(z.coerce.number().int('Use um número inteiro de dias.').min(1, 'Mínimo de 1 dia.').max(3650)),
    itens,
  })
  .superRefine((d, ctx) => {
    if (d.com_prazo && !d.validade_dias) {
      ctx.addIssue({ code: 'custom', path: ['validade_dias'], message: 'Informe a validade em dias.' })
    }
  })

export const alternarModeloSchema = z.object({ id, ativo: z.boolean() })

// --- Venda / renovação ----------------------------------------------------------
const camposVenda = {
  modo: z.enum(['modelo', 'personalizado'], 'Escolha um modelo ou monte um pacote personalizado.'),
  template_id: opcional(id),
  nome_pacote: opcional(z.string().trim().max(120, 'Nome muito longo.')),
  itens: opcional(itens),
  valor: dinheiro,
  forma_pagamento: z.enum(['pix', 'dinheiro', 'cartao_credito', 'cartao_debito'], 'Escolha a forma de pagamento.'),
  data_pagamento: dataISO.refine((d) => d <= hojeSP(), 'A data do pagamento não pode ser no futuro.'),
  com_prazo: simNao,
  data_vencimento: opcional(dataISO),
  usados: opcional(usados),
}

type DadosVenda = z.infer<z.ZodObject<typeof camposVenda>>

function validarVenda(d: DadosVenda, ctx: z.RefinementCtx) {
  if (d.modo === 'modelo' && !d.template_id) {
    ctx.addIssue({ code: 'custom', path: ['template_id'], message: 'Escolha um modelo de pacote.' })
  }
  if (d.modo === 'personalizado') {
    if (!d.nome_pacote || d.nome_pacote.length < 2) {
      ctx.addIssue({ code: 'custom', path: ['nome_pacote'], message: 'Dê um nome ao pacote.' })
    }
    if (!d.itens?.length) {
      ctx.addIssue({ code: 'custom', path: ['itens'], message: 'Adicione ao menos um serviço.' })
    }
  }
  if (d.com_prazo) {
    if (!d.data_vencimento) {
      ctx.addIssue({ code: 'custom', path: ['data_vencimento'], message: 'Informe a data de vencimento.' })
    } else if (d.data_vencimento < d.data_pagamento) {
      ctx.addIssue({ code: 'custom', path: ['data_vencimento'], message: 'O vencimento deve ser depois do pagamento.' })
    }
  }
}

export const vendaSchema = z.object({ client_id: id, ...camposVenda }).superRefine(validarVenda)

export const preCadastroSchema = z.object({
  nome_completo: z.string().trim().min(2, 'Informe o nome do cliente.').max(120, 'Nome muito longo.'),
  telefone: telefoneSchema,
  ativar_pacote: simNao,
})

/** Parâmetros de vender_pacote a partir do formulário validado. */
export function paramsVenda(clientId: string, d: DadosVenda) {
  const usadosValidos = d.usados?.filter((u) => u.quantidade > 0) ?? []
  return {
    p_client_id: clientId,
    p_valor_pago_centavos: d.valor,
    p_forma_pagamento: d.forma_pagamento,
    p_template_id: d.modo === 'modelo' ? (d.template_id ?? null) : null,
    p_nome_pacote: d.modo === 'personalizado' ? (d.nome_pacote ?? null) : null,
    p_itens: d.modo === 'personalizado' ? (d.itens ?? null) : null,
    p_data_pagamento: d.data_pagamento,
    p_data_vencimento: d.com_prazo ? (d.data_vencimento ?? null) : null,
    p_sem_validade: !d.com_prazo,
    p_usados: usadosValidos.length ? usadosValidos : null,
  }
}

export const vendaSemClienteSchema = z.object(camposVenda).superRefine(validarVenda)

// --- Baixa rápida e estorno -----------------------------------------------------
export const baixaSchema = z.object({ client_package_id: id, service_id: id, request_id: id })

export const estornoSchema = z.object({
  log_id: id,
  motivo: z.string().trim().min(3, 'Informe o motivo (mínimo 3 letras).').max(300, 'Motivo muito longo.'),
})
