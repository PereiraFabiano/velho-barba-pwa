import { timingSafeEqual } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { createServiceClient } from '@/lib/supabase/servico'
import { enviarTemplateLembrete, metaConfigurada } from '@/lib/whatsapp-meta'
import { parametrosTemplate, statusLembrete, turnoAtual, type TurnoLembrete } from '@/lib/lembretes'
import { turnoSchema } from '@/lib/validation/lembretes'

// Lembretes automáticos (Vercel Cron — vercel.json: 08:00 e 18:00 de Brasília).
//   08:00 → turno "hoje_tarde" (horários de hoje a partir das 13:00)
//   18:00 → turno "amanha_manha" (horários de amanhã até 12:59)
// A Vercel envia "Authorization: Bearer <CRON_SECRET>". Sem as variáveis da Meta, só informa o que enviaria.
// Teste manual: curl -H "Authorization: Bearer $CRON_SECRET" "https://SEU-DOMINIO/api/cron/lembretes?turno=hoje_tarde"

function autorizado(request: NextRequest) {
  const segredo = process.env.CRON_SECRET
  if (!segredo) return false
  const recebido = Buffer.from(request.headers.get('authorization') ?? '')
  const esperado = Buffer.from(`Bearer ${segredo}`)
  return recebido.length === esperado.length && timingSafeEqual(recebido, esperado)
}

export async function GET(request: NextRequest) {
  if (!process.env.CRON_SECRET) {
    return NextResponse.json({ ok: false, erro: 'CRON_SECRET não configurada.' }, { status: 500 })
  }
  if (!autorizado(request)) {
    return NextResponse.json({ ok: false, erro: 'Não autorizado.' }, { status: 401 })
  }

  const pedido = turnoSchema.safeParse(request.nextUrl.searchParams.get('turno') ?? undefined)
  const turno: TurnoLembrete = pedido.success ? pedido.data : turnoAtual()
  const automatico = metaConfigurada()

  const supabase = createServiceClient()
  if (!supabase) {
    return NextResponse.json({
      ok: true,
      ativo: false,
      turno,
      motivo: 'Disparo automático desativado: SUPABASE_SERVICE_ROLE_KEY não configurada (os lembretes seguem pelo painel).',
    })
  }

  const { data, error } = await supabase.rpc('lembretes_janela', { p_turno: turno })
  if (error) {
    console.error('[cron-lembretes]', { code: error.code, message: error.message })
    return NextResponse.json({ ok: false, erro: 'Falha ao consultar os lembretes.' }, { status: 500 })
  }
  const pendentes = data.filter((a) => statusLembrete(a) === 'pendente')

  if (!automatico) {
    return NextResponse.json({
      ok: true,
      ativo: false,
      turno,
      pendentes: pendentes.length,
      motivo: 'Disparo automático desativado: configure WHATSAPP_TOKEN e WHATSAPP_PHONE_NUMBER_ID (os lembretes seguem pelo painel).',
    })
  }

  let enviados = 0
  let semTelefone = 0
  const falhas: { id: string; erro: string }[] = []
  for (const a of pendentes) {
    if (!a.telefone) {
      semTelefone++
      continue
    }
    // Reserva antes de enviar: outra execução (ou o admin pelo painel) não manda em dobro
    const { data: reservado, error: erroReserva } = await supabase.rpc('reservar_lembrete', { p_appointment_id: a.id })
    if (erroReserva || !reservado) continue

    const envio = await enviarTemplateLembrete({ telefone: a.telefone, token: a.confirmation_token, ...parametrosTemplate(a) })
    if (envio.ok) {
      enviados++
    } else {
      falhas.push({ id: a.id, erro: envio.erro })
      await supabase.rpc('liberar_lembrete', { p_appointment_id: a.id })
    }
  }
  if (falhas.length) console.error('[cron-lembretes] falhas no envio', falhas)

  return NextResponse.json({ ok: true, ativo: true, turno, pendentes: pendentes.length, enviados, semTelefone, falhas: falhas.length })
}
