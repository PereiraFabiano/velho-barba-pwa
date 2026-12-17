import { Suspense, type ReactNode } from 'react'
import { connection } from 'next/server'
import { Cabecalho } from '@/components/cabecalho'
import { NavEquipe } from '@/components/admin/nav-equipe'
import { ConteudoEquipe } from '@/components/admin/conteudo-equipe'
import { ProvedorPerfilEquipe } from '@/components/admin/perfil-equipe'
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
  // A sessão só é lida na visita de verdade, não no prefetch (o cliente do Supabase usa Date.now())
  await connection()
  const profile = await requireRole(['barber', 'admin'])
  const admin = profile.role === 'admin'
  return (
    <ProvedorPerfilEquipe perfil={{ id: profile.id, admin }}>
      <Cabecalho nome={profile.nome_completo} subtitulo={admin ? 'Administrador' : 'Barbeiro'} />
      <ConteudoEquipe>{children}</ConteudoEquipe>
      <NavEquipe admin={admin} />
    </ProvedorPerfilEquipe>
  )
}
