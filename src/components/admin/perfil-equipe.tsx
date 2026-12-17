'use client'

import { createContext, useContext, type ReactNode } from 'react'

export type PerfilEquipe = { id: string; admin: boolean }

const Contexto = createContext<PerfilEquipe | null>(null)

/** Quem está logado na área da equipe (lido uma vez no layout). Só orienta a interface: quem autoriza é o banco. */
export function ProvedorPerfilEquipe({ perfil, children }: { perfil: PerfilEquipe; children: ReactNode }) {
  return <Contexto.Provider value={perfil}>{children}</Contexto.Provider>
}

export function usePerfilEquipe() {
  const perfil = useContext(Contexto)
  if (!perfil) throw new Error('usePerfilEquipe fora do layout de /admin')
  return perfil
}
