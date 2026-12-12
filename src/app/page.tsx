import { redirect } from 'next/navigation'
import { exigirPerfil, rotaInicialPorRole } from '@/lib/auth'

// Página só de redirecionamento: pode bloquear a navegação.
export const instant = false

/** Porta de entrada: decide o destino pelo role do usuário. */
export default async function Home() {
  const profile = await exigirPerfil()
  redirect(rotaInicialPorRole(profile.role))
}
