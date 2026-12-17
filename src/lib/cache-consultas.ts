'use client'

import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'

// Cache em memória das consultas feitas no navegador (telas da equipe). Vive enquanto o app está aberto.
// Regra: o que já foi visto aparece NA HORA e é sempre conferido de novo em segundo plano ao abrir a tela,
// trocar de filtro/data ou voltar ao app — a tela nunca espera a rede para trocar, nem fica com dado velho.

export type Consulta<T> = {
  /** identifica o dado (ex.: "caixa|2026-12-01|2026-12-31") */
  chave: string
  /** `parcial` mostra o que já chegou antes de terminar (só na primeira carga, para não piscar depois). */
  buscar: (parcial: (dados: T) => void) => Promise<T>
}

type Registro = { em: number; dados: unknown; erro: boolean; buscando: boolean }

/** Buscas repetidas neste intervalo são a mesma (toques rápidos, pré-carga logo antes de abrir). */
const RECENTE_MS = 2_000
const MAX_REGISTROS = 120

const NADA: Registro = { em: 0, dados: undefined, erro: false, buscando: false }
const registros = new Map<string, Registro>()
const emVoo = new Map<string, Promise<void>>()
const ativas = new Map<string, { consulta: Consulta<unknown>; telas: number }>()
const ouvintes = new Set<() => void>()

function assinar(f: () => void) {
  ouvintes.add(f)
  return () => {
    ouvintes.delete(f)
  }
}

function gravar(chave: string, registro: Registro) {
  registros.delete(chave) // volta para o fim: os primeiros do Map são os menos usados
  registros.set(chave, registro)
  if (registros.size > MAX_REGISTROS) {
    for (const antiga of registros.keys()) {
      if (!ativas.has(antiga) && !emVoo.has(antiga)) {
        registros.delete(antiga)
        break
      }
    }
  }
  ouvintes.forEach((f) => f())
}

function buscarConsulta<T>(consulta: Consulta<T>, forcar = false): Promise<void> {
  const { chave } = consulta
  const andamento = emVoo.get(chave)
  if (andamento && !forcar) return andamento
  const atual = registros.get(chave) ?? NADA
  if (!forcar && !atual.erro && atual.dados !== undefined && Date.now() - atual.em < RECENTE_MS) return Promise.resolve()

  gravar(chave, { ...atual, buscando: true })
  // Uma busca forçada (depois de uma alteração) descarta a que estava em andamento: a resposta dela é velha
  const vale = () => emVoo.get(chave) === promessa
  const promessa: Promise<void> = consulta
    .buscar((dados) => {
      if (vale() && registros.get(chave)?.dados === undefined) {
        gravar(chave, { em: 0, dados, erro: false, buscando: true })
      }
    })
    .then(
      (dados) => {
        if (!vale()) return
        emVoo.delete(chave)
        gravar(chave, { em: Date.now(), dados, erro: false, buscando: false })
      },
      (e: unknown) => {
        if (!vale()) return
        emVoo.delete(chave)
        console.error(`[consulta] ${chave.split('|')[0]}`, e instanceof Error ? e.message : e)
        // Mantém o que já estava na tela: o erro vira aviso, nunca "lista vazia"
        gravar(chave, { ...(registros.get(chave) ?? NADA), erro: true, buscando: false })
      },
    )
  emVoo.set(chave, promessa)
  return promessa
}

/** Busca antes de precisar (aba vizinha, semana seguinte). Não repete o que já está em memória. */
export function precarregar(consulta: Consulta<unknown>) {
  if (!registros.has(consulta.chave)) void buscarConsulta(consulta)
}

/** Dado em memória ou, na falta dele, buscado agora — para consultas que dependem de outra. */
export async function obter<T>(consulta: Consulta<T>): Promise<T> {
  if (registros.get(consulta.chave)?.dados === undefined) await buscarConsulta(consulta)
  const registro = registros.get(consulta.chave)
  if (registro?.dados === undefined) throw new Error(`Não foi possível carregar: ${consulta.chave.split('|')[0]}`)
  return registro.dados as T
}

/**
 * Depois de gravar algo no banco: busca de novo tudo que está na tela. Resolve quando os dados novos
 * chegaram — quem chama mantém o botão em "carregando" até lá.
 */
export async function recarregarAtivas() {
  await Promise.all([...ativas.values()].map(({ consulta }) => buscarConsulta(consulta, true)))
}

if (typeof document !== 'undefined') {
  // PWA reaberto depois de um tempo: confere o que está na tela
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') ativas.forEach(({ consulta }) => void buscarConsulta(consulta))
  })
}

/**
 * Lê uma consulta com cache. `gatilho`: quando muda (filtro, data), confere o dado de novo em segundo plano
 * mesmo que a chave seja a mesma. `consulta` nula = nada a buscar ainda.
 */
export function useConsulta<T>(consulta: Consulta<T> | null, gatilho?: string) {
  const chave = consulta?.chave ?? null
  const registro = useSyncExternalStore(
    assinar,
    () => (chave !== null && registros.get(chave)) || NADA,
    () => NADA,
  )
  const ultima = useRef(consulta)
  useEffect(() => {
    ultima.current = consulta
  })

  useEffect(() => {
    if (chave === null || !ultima.current) return
    const atual = ativas.get(chave)
    ativas.set(chave, { consulta: ultima.current, telas: (atual?.telas ?? 0) + 1 })
    return () => {
      const a = ativas.get(chave)
      if (!a) return
      if (a.telas <= 1) ativas.delete(chave)
      else ativas.set(chave, { ...a, telas: a.telas - 1 })
    }
  }, [chave])

  useEffect(() => {
    if (chave !== null && ultima.current) void buscarConsulta(ultima.current)
  }, [chave, gatilho])

  const tentarDeNovo = useCallback(() => {
    if (ultima.current) void buscarConsulta(ultima.current, true)
  }, [])

  return {
    dados: registro.dados as T | undefined,
    erro: registro.erro && !registro.buscando,
    buscando: registro.buscando,
    tentarDeNovo,
  }
}
