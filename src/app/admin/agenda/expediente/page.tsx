import type { Metadata } from 'next'
import { Suspense } from 'react'
import { CalendarOff } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { exigirPerfil } from '@/lib/auth'
import { exigir, listarBarbeiros } from '@/lib/dados'
import { formatarDataHora, formatarHorario, hojeSP } from '@/lib/format'
import type { DiaExpediente } from '@/lib/validation/agenda'
import { Carregando } from '@/components/ui/carregando'
import { Voltar } from '@/components/ui/voltar'
import { ExpedienteForm } from '@/components/agenda/expediente-form'
import { BloqueioForm, RemoverBloqueio } from '@/components/agenda/bloqueio-form'

export const metadata: Metadata = { title: 'Expediente e folgas' }

export default function ExpedientePage() {
  return (
    <div className="space-y-5">
      <Voltar href="/admin/agenda">Agenda</Voltar>
      <h1 className="text-lg font-semibold">Expediente e folgas</h1>
      <Suspense fallback={<Carregando />}>
        <Expediente />
      </Suspense>
    </div>
  )
}

const PADRAO: Omit<DiaExpediente, 'dia_semana' | 'ativo'> = {
  abertura: '09:00',
  fechamento: '19:00',
  almoco: true,
  almoco_inicio: '12:00',
  almoco_fim: '13:00',
}

async function Expediente() {
  const perfil = await exigirPerfil()
  const admin = perfil.role === 'admin'
  const supabase = await createClient()
  const [barbeiros, horarios, bloqueios] = await Promise.all([
    listarBarbeiros(supabase),
    supabase
      .from('barber_hours')
      .select('barber_id, dia_semana, hora_abertura, hora_fechamento, almoco_inicio, almoco_fim, ativo')
      .then((r) => exigir(r, 'expediente')),
    supabase
      .from('schedule_blocks')
      .select('id, barber_id, inicio, fim, motivo')
      .gte('fim', new Date().toISOString())
      .order('inicio')
      .then((r) => exigir(r, 'bloqueios')),
  ])

  // Barbeiro edita só o próprio expediente; admin edita todos
  const editaveis = barbeiros.filter((b) => admin || b.id === perfil.id)
  const nome = (id: string | null) => (id ? (barbeiros.find((b) => b.id === id)?.nome_completo ?? 'Barbeiro') : 'Barbearia inteira')

  function diasDe(barberId: string): DiaExpediente[] {
    return Array.from({ length: 7 }, (_, dia) => {
      const h = horarios.find((x) => x.barber_id === barberId && x.dia_semana === dia)
      if (!h) return { dia_semana: dia, ativo: false, ...PADRAO }
      return {
        dia_semana: dia,
        ativo: h.ativo,
        abertura: formatarHorario(h.hora_abertura),
        fechamento: formatarHorario(h.hora_fechamento),
        almoco: !!h.almoco_inicio,
        almoco_inicio: formatarHorario(h.almoco_inicio) || PADRAO.almoco_inicio,
        almoco_fim: formatarHorario(h.almoco_fim) || PADRAO.almoco_fim,
      }
    })
  }

  return (
    <div className="space-y-8">
      <section className="space-y-4">
        <p className="text-sm text-zinc-500">
          Os horários oferecidos aos clientes seguem o expediente abaixo, em intervalos da duração de cada serviço,
          a partir da abertura e do fim do almoço.
        </p>
        {editaveis.map((b) => (
          <ExpedienteForm key={b.id} barberId={b.id} nome={b.nome_completo} dias={diasDe(b.id)} />
        ))}
      </section>

      <section className="space-y-3">
        <h2 className="flex items-center gap-2 font-semibold">
          <CalendarOff className="size-5 text-amber-400" aria-hidden />
          Folgas e bloqueios
        </h2>
        {bloqueios.length ? (
          <ul className="divide-y divide-zinc-800 overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/60">
            {bloqueios.map((b) => (
              <li key={b.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {b.motivo} <span className="text-sm font-normal text-zinc-500">· {nome(b.barber_id)}</span>
                  </p>
                  <p className="text-xs text-zinc-500">
                    {formatarDataHora(b.inicio)} até {formatarDataHora(b.fim)}
                  </p>
                </div>
                {(admin || b.barber_id === perfil.id) && <RemoverBloqueio id={b.id} />}
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-2xl border border-dashed border-zinc-800 p-5 text-center text-sm text-zinc-500">
            Nenhuma folga ou bloqueio futuro.
          </p>
        )}
        <BloqueioForm
          barbeiros={editaveis.map((b) => ({ id: b.id, nome: b.nome_completo }))}
          permiteGeral={admin}
          padrao={admin ? '' : perfil.id}
          hoje={hojeSP()}
        />
      </section>
    </div>
  )
}
