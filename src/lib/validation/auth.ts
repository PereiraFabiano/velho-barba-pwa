import { z } from 'zod'
import { normalizarTelefone, telefoneValido } from '@/lib/format'

const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('Informe um e-mail válido.'))

const senha = z
  .string()
  .min(8, 'A senha deve ter pelo menos 8 caracteres.')
  .max(72, 'A senha deve ter no máximo 72 caracteres.')
  .regex(/[A-Za-z]/, 'A senha deve conter ao menos uma letra.')
  .regex(/\d/, 'A senha deve conter ao menos um número.')

export const telefoneSchema = z
  .string()
  .trim()
  .refine(telefoneValido, 'Informe um celular válido com DDD, ex.: (11) 98765-4321.')
  .transform(normalizarTelefone)

const nomeCompleto = z
  .string()
  .trim()
  .min(3, 'Informe seu nome completo.')
  .max(120, 'Nome muito longo.')
  .refine((v) => v.split(/\s+/).length >= 2, 'Informe nome e sobrenome.')

export const loginSchema = z.object({
  email,
  senha: z.string().min(1, 'Informe sua senha.'),
  next: z.string().optional(),
})

export const cadastroSchema = z
  .object({
    nome_completo: nomeCompleto,
    telefone: telefoneSchema,
    email,
    senha,
    confirmar_senha: z.string(),
  })
  .refine((d) => d.senha === d.confirmar_senha, {
    message: 'As senhas não conferem.',
    path: ['confirmar_senha'],
  })

export const conviteCadastroSchema = z
  .object({
    token: z.string().min(16, 'Convite inválido.'),
    email,
    senha,
    confirmar_senha: z.string(),
  })
  .refine((d) => d.senha === d.confirmar_senha, {
    message: 'As senhas não conferem.',
    path: ['confirmar_senha'],
  })

/** "Meu cadastro" do cliente: só nome e telefone (e-mail é o login, não muda por aqui). */
export const meuCadastroSchema = z.object({
  nome_completo: nomeCompleto,
  telefone: telefoneSchema,
})

export const conviteTokenSchema = z.string().trim().min(16).max(128)

/** Estado retornado pelas Server Actions de formulário. */
export type FormState = {
  ok?: boolean
  mensagem?: string
  erros?: Partial<Record<string, string[]>>
  valores?: Record<string, string>
}

export function errosDoZod(error: z.ZodError): FormState['erros'] {
  return z.flattenError(error).fieldErrors as FormState['erros']
}
