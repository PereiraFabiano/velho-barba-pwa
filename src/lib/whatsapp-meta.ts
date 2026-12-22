import 'server-only'

// Envio automático pela WhatsApp Cloud API (Meta) — usado por /api/cron/lembretes quando ativado.
// Mensagem iniciada pela empresa precisa de TEMPLATE aprovado no WhatsApp Manager (categoria "Utilidade").
// Modelo sugerido (pt_BR), com um botão do tipo URL dinâmica:
//   Corpo:  Olá, {{1}}! Lembrete do seu horário na Velho Barba: {{2}} às {{3}} com {{4}}.
//           Toque no botão para confirmar ou cancelar.
//   Botão:  "Confirmar horário" → https://SEU-DOMINIO/confirmar/{{1}}   (o {{1}} do botão recebe o token)
//
// Variáveis (somente servidor — nunca use NEXT_PUBLIC_):
//   WHATSAPP_TOKEN             token permanente de um usuário do sistema (Business Manager)
//   WHATSAPP_PHONE_NUMBER_ID   ID do número (não é o telefone) em WhatsApp > Configuração da API
//   WHATSAPP_TEMPLATE_LEMBRETE nome do template aprovado (padrão: lembrete_horario)
//   WHATSAPP_TEMPLATE_IDIOMA   código do idioma do template (padrão: pt_BR)
//   WHATSAPP_API_VERSION       versão da Graph API (padrão: v23.0)

const VERSAO_PADRAO = 'v23.0'
const TEMPLATE_PADRAO = 'lembrete_horario'
const TEMPO_LIMITE_MS = 10_000

type ConfigMeta = { token: string; phoneNumberId: string; template: string; idioma: string; versao: string }

function configMeta(): ConfigMeta | null {
  const token = process.env.WHATSAPP_TOKEN
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID
  if (!token || !phoneNumberId) return null
  return {
    token,
    phoneNumberId,
    template: process.env.WHATSAPP_TEMPLATE_LEMBRETE || TEMPLATE_PADRAO,
    idioma: process.env.WHATSAPP_TEMPLATE_IDIOMA || 'pt_BR',
    versao: process.env.WHATSAPP_API_VERSION || VERSAO_PADRAO,
  }
}

/** O disparo automático só liga com o token e o ID do número configurados. */
export function metaConfigurada() {
  return configMeta() !== null
}

export type ResultadoEnvioMeta = { ok: true; mensagemId: string } | { ok: false; erro: string }

/**
 * Envia o template de lembrete. `telefone` já normalizado (só dígitos, com DDI 55).
 * Nunca lança: falha de rede ou recusa da Meta voltam como { ok: false } para o cron liberar o lembrete.
 */
export async function enviarTemplateLembrete(dados: {
  telefone: string
  nome: string
  dia: string
  hora: string
  barbeiro: string
  token: string
}): Promise<ResultadoEnvioMeta> {
  const cfg = configMeta()
  if (!cfg) return { ok: false, erro: 'WhatsApp Cloud API não configurada.' }

  const texto = (t: string) => ({ type: 'text', text: t })
  const corpo = {
    messaging_product: 'whatsapp',
    to: dados.telefone.replace(/\D/g, ''),
    type: 'template',
    template: {
      name: cfg.template,
      language: { code: cfg.idioma },
      components: [
        { type: 'body', parameters: [texto(dados.nome), texto(dados.dia), texto(dados.hora), texto(dados.barbeiro)] },
        { type: 'button', sub_type: 'url', index: '0', parameters: [texto(dados.token)] },
      ],
    },
  }

  try {
    const resposta = await fetch(`https://graph.facebook.com/${cfg.versao}/${cfg.phoneNumberId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
      cache: 'no-store',
    })
    const json = (await resposta.json().catch(() => null)) as {
      messages?: { id: string }[]
      error?: { message?: string; code?: number }
    } | null
    const id = json?.messages?.[0]?.id
    if (!resposta.ok || !id) {
      return { ok: false, erro: `Meta ${resposta.status}: ${json?.error?.message ?? 'resposta inesperada'}` }
    }
    return { ok: true, mensagemId: id }
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : 'Falha de rede' }
  }
}
