import { Suspense, type ReactNode } from 'react'
import { Cabecalho } from '@/components/cabecalho'
import { NavEquipe } from '@/components/admin/nav-equipe'
import { Carregando } from '@/components/ui/carregando'
import { requireRole } from '@/lib/auth'

export default function AdminLayout({ children }: LayoutProps<'/admin'>) {
  return (
    <div className="min-h-dvh">
      <Suspense fallback={<Carregando />}>
        <AreaEquipe>{children}</AreaEquipe>
      </Suspense>
    </div>
  )
}

async function AreaEquipe({ children }: { children: ReactNode }) {
  const profile = await requireRole(['barber', 'admin'])
  return (
    <>
      <Cabecalho nome={profile.nome_completo} subtitulo={profile.role === 'admin' ? 'Administrador' : 'Barbeiro'} />
      <main className="mx-auto max-w-3xl px-4 pt-5 pb-28 sm:px-5">{children}</main>
      <NavEquipe />
    </>
  )
}
