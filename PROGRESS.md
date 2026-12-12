# PROGRESS — Velho Barba PWA

Legenda: ✅ concluído · 🔄 em andamento · ⏳ pendente · ❓ decisão em aberto

## Fase 1 — Fundação (✅ concluída em 11/12/2026)
- ✅ Projeto Next.js 16.5 (App Router, TS estrito, Tailwind 4, Cache Components) + Zod 4 + Lucide
- ✅ Clientes Supabase: browser (`lib/supabase/client.ts`), servidor (`server.ts`), proxy de sessão (`src/proxy.ts`)
- ✅ `.env.example`
- ✅ `supabase/schema.sql`: 8 tabelas, enums, RLS em todas as tabelas, fuso `America/Sao_Paulo`
  - exclusion constraint contra sobreposição de horários `agendado` por barbeiro
  - CHECK `usada + reservada <= total`, sem saldos negativos
  - triggers: normalização de telefone, guarda contra escalonamento de role, criação/vínculo de profile no cadastro,
    reserva/consumo/liberação de créditos pelo status do agendamento, pacote → `concluido` ao esgotar
  - RPCs: `consultar_convite`, `aceitar_convite`, `listar_barbeiros`, `vender_pacote` (snapshot), `expirar_pacotes_vencidos`
- ✅ `supabase/seed.sql` (fictício): 2 barbeiros (1 admin), 3 serviços de 60 min, 3 modelos, 5 clientes (2 com login, 3 via convite), 2 pacotes vendidos, 2 agendamentos
- ✅ Telas: `/login`, `/cadastro`, `/convite/[token]` (cadastro novo ou vínculo de conta existente), redirecionamento por role (`/app` x `/admin`)
- ✅ PWA: manifest, ícones (any + maskable + apple-touch), meta tags iOS/Android, service worker (cache só de assets estáticos + página offline)
- ✅ Validação: `npm run typecheck`, `npm run lint` e `next build` sem erros; schema + seed testados em Postgres (PGlite) com cenários de RLS, convite, sobreposição e créditos

## Fase 2 — Pacotes flexíveis, créditos e migração das cadernetas (✅ concluída em 12/12/2026)
- ✅ Banco (`patches/2026-12-12_pacotes-creditos-migracao.sql`, espelhado no `schema.sql`):
  - `vender_pacote` aceita vencimento explícito (`p_data_vencimento`), venda "sem prazo" mesmo de modelo com prazo (`p_sem_validade`)
    e saldo já usado na caderneta (`p_usados` → log `migracao_inicial`); pacote com pagamento antigo e vencimento passado entra como `expirado`;
    pagamento no futuro é recusado. Vendas anteriores nunca são alteradas (renovação = novo ciclo)
  - `salvar_modelo_pacote`: cria/edita modelo e substitui os itens numa transação
  - `registrar_atendimento` (baixa rápida): trava o pacote, respeita créditos reservados por agendamentos,
    idempotente por `request_id` (coluna única em `package_usage_logs`)
  - `estornar_lancamento`: motivo obrigatório, 1 estorno por lançamento (`estorno_de` único), devolve o crédito e reabre pacote `concluido`
  - `historico_servicos`: lançamentos + avulsos concluídos com nome do barbeiro, sem abrir `profiles` ao cliente; observações só para a equipe
  - `package_usage_logs` sem INSERT direto pela API (nem equipe): logs só nascem por RPC/trigger
- ✅ `/admin/pacotes`: lista com switch ativo/inativo, construtor (serviços com −/+, preço com comparação ao avulso, toggle com/sem prazo)
- ✅ `/admin/clientes`: busca por nome/telefone, badges de pacote ativo e "sem app"
- ✅ `/admin/clientes/novo`: pré-cadastro (nome + celular, checa telefone duplicado) já ativando o pacote atual com data original e saldo usado no papel
- ✅ `/admin/clientes/[id]`: convite (copiar mensagem com link / abrir no WhatsApp), pacotes ativos com **baixa rápida** (botões grandes,
  trava contra clique duplo + "Desfazer"), barras de créditos, histórico com **Estornar** (motivo), pacotes anteriores
- ✅ `/admin/clientes/[id]/pacote`: venda/renovação por modelo (valor e vencimento ajustáveis) ou personalizada; Pix/Dinheiro/Crédito/Débito
- ✅ `/app`: card do pacote ativo (pagamento, validade ou "Sem prazo — válido até concluir os atendimentos", barra por serviço com
  Contratados/Realizados/Reservados/Disponíveis), sem pacote → serviços avulsos + botão agendar; histórico com barbeiro
- ✅ Navegação inferior da equipe (Painel / Clientes / Pacotes)
- ✅ Validação: `typecheck`, `lint`, `next build`; schema + seed + patch testados em PGlite (banco novo **e** atualização do banco da Fase 1)
  com cenários de modelo, migração, idempotência, reserva, conclusão automática, estorno e permissões
- ⏳ Agendar `expirar_pacotes_vencidos()` com pg_cron (hoje a baixa rápida já recusa pacote vencido mesmo antes do job)
- ⏳ CRUD de serviços (admin)

## Fase 3 — Agendamento online ⏳
- ⏳ RPC `horarios_disponiveis(barber_id, data, service_id)` (sem expor dados de outros clientes)
- ⏳ RPC `agendar_horario` (cliente) com regras de antecedência e expediente
- ⏳ RPC `cancelar_agendamento` (cliente) com prazo mínimo
- ⏳ Tabela de expediente/folgas dos barbeiros
- ⏳ Telas do cliente: escolher serviço → barbeiro → dia → horário; meus agendamentos (hoje `/app/agendar` é um placeholder)
- ⏳ Agenda do barbeiro (dia/semana), concluir / faltou / cancelar

## Fase 4 — Polimento ⏳
- ⏳ Recuperação de senha
- ⏳ Notificações (lembrete de horário) — Web Push e/ou WhatsApp
- ⏳ Relatórios (faturamento por forma de pagamento, pacotes vendidos)

## Decisões em aberto ❓
- ❓ **Falta (`nao_compareceu`) consome crédito?** Hoje a reserva é **liberada** (crédito volta). Mudar em `appointments_movimentar_creditos` se a barbearia preferir cobrar.
- ❓ Antecedência mínima para agendar/cancelar (ex.: 2h?).
- ❓ Confirmação de e-mail obrigatória no Supabase Auth? (o app suporta os dois modos)
- ❓ Estorno de consumo ligado a agendamento: o crédito volta, mas o agendamento continua `concluido` (histórico preservado). Ok?
- ❓ Baixa rápida registra o barbeiro logado como quem atendeu. Precisa escolher outro barbeiro na hora?
- ❓ Unificação de cadastros duplicados (cliente que se cadastrou sozinho antes de receber o convite e já tem histórico).

## Log de alterações do banco
| Data | Mudança |
|---|---|
| 11/12/2026 | Schema inicial (Fase 1) |
| 11/12/2026 | `patches/2026-12-11_corrige-perfil-apos-cadastro.sql`: GRANTs explícitos de tabela (cliente novo caía em `/login?erro=perfil` por `permission denied for table profiles`), `criar_profile_cliente`, trigger do Auth resiliente, RPC `garantir_meu_perfil`, backfill de usuários sem profile |
| 12/12/2026 | `patches/2026-12-12_pacotes-creditos-migracao.sql`: `package_usage_logs.request_id`/`estorno_de`, INSERT direto em logs revogado, `vender_pacote` (vencimento explícito, sem prazo, `p_usados`), RPCs `salvar_modelo_pacote`, `registrar_atendimento`, `estornar_lancamento`, `historico_servicos` |
