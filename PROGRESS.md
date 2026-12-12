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

## Fase 2 — Agendamento online ⏳
- ⏳ RPC `horarios_disponiveis(barber_id, data, service_id)` (sem expor dados de outros clientes)
- ⏳ RPC `agendar_horario` (cliente) com regras de antecedência e expediente
- ⏳ RPC `cancelar_agendamento` (cliente) com prazo mínimo
- ⏳ Tabela de expediente/folgas dos barbeiros
- ⏳ Telas do cliente: escolher serviço → barbeiro → dia → horário; meus agendamentos
- ⏳ Agenda do barbeiro (dia/semana), concluir / faltou / cancelar

## Fase 3 — Gestão de pacotes e migração das cadernetas ⏳
- ⏳ CRUD de serviços (admin) e modelos de pacote (equipe)
- ⏳ Venda de pacote (modelo ou sob medida) usando `vender_pacote`
- ⏳ Pré-cadastro de clientes + link de convite (compartilhar via WhatsApp)
- ⏳ Migração: lançar saldo já usado (`migracao_inicial`)
- ⏳ Estorno de consumo (RPC que devolve crédito e grava `estorno`)
- ⏳ Agendar `expirar_pacotes_vencidos()` com pg_cron

## Fase 4 — Polimento ⏳
- ⏳ Recuperação de senha
- ⏳ Notificações (lembrete de horário) — Web Push e/ou WhatsApp
- ⏳ Relatórios (faturamento por forma de pagamento, pacotes vendidos)

## Decisões em aberto ❓
- ❓ **Falta (`nao_compareceu`) consome crédito?** Hoje a reserva é **liberada** (crédito volta). Mudar em `appointments_movimentar_creditos` se a barbearia preferir cobrar.
- ❓ Antecedência mínima para agendar/cancelar (ex.: 2h?).
- ❓ Confirmação de e-mail obrigatória no Supabase Auth? (o app suporta os dois modos)
- ❓ Unificação de cadastros duplicados (cliente que se cadastrou sozinho antes de receber o convite e já tem histórico).

## Log de alterações do banco
| Data | Mudança |
|---|---|
| 11/12/2026 | Schema inicial (Fase 1) |
| 11/12/2026 | `patches/2026-12-11_corrige-perfil-apos-cadastro.sql`: GRANTs explícitos de tabela (cliente novo caía em `/login?erro=perfil` por `permission denied for table profiles`), `criar_profile_cliente`, trigger do Auth resiliente, RPC `garantir_meu_perfil`, backfill de usuários sem profile |
