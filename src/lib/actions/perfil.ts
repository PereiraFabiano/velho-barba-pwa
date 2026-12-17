'use server'

import { refresh } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { exigirPerfil } from '@/lib/auth'
import { errosDoZod, meuCadastroSchema, type FormState } from '@/lib/validation/auth'

/**
 * Cliente atualiza o próprio nome e telefone. Escrita direta em `profiles`, protegida pelo RLS
 * (`profiles_update`: auth_user_id = auth.uid()) e pelo trigger `profiles_guard` (role, vínculo,
 * convite e `ativo` não mudam por aqui). O telefone é normalizado pelo Zod e de novo pelo trigger.
 */
export async function atualizarMeuCadastroAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const valores = {
    nome_completo: String(formData.get('nome_completo') ?? ''),
    telefone: String(formData.get('telefone') ?? ''),
  }
  const parsed = meuCadastroSchema.safeParse(valores)
  if (!parsed.success) return { erros: errosDoZod(parsed.error), mensagem: 'Revise os dados.', valores }

  const perfil = await exigirPerfil()
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('profiles')
    .update({ nome_completo: parsed.data.nome_completo, telefone: parsed.data.telefone })
    .eq('id', perfil.id)
    .select('id')
  if (error) {
    console.error('[meu-cadastro] falha ao salvar', { code: error.code, message: error.message })
    return { mensagem: 'Não foi possível salvar. Tente novamente.', valores }
  }
  if (!data?.length) {
    // RLS filtrou a linha: não é o próprio perfil (não deveria acontecer)
    console.error('[meu-cadastro] nenhuma linha atualizada', { profileId: perfil.id })
    return { mensagem: 'Não foi possível salvar. Tente novamente.', valores }
  }

  refresh() // cabeçalho ("Olá, Nome") e telas abertas com o nome novo
  return { ok: true, mensagem: 'Dados atualizados.' }
}
