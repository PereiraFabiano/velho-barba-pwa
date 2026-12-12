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
- ✅ Agendar `expirar_pacotes_vencidos()` com pg_cron (Fase 4; exige a extensão habilitada)
- ⏳ CRUD de serviços (admin)

## Fase 3 — Agendamento online (✅ concluída em 12/12/2026)
- ✅ Banco (`patches/2026-12-12_agenda-online.sql`, espelhado no `schema.sql`; rodar **depois** do patch de pacotes):
  - `barber_hours`: expediente semanal por barbeiro (dia 0–6, abertura, fechamento, almoço opcional, ativo; 1 linha por dia)
  - `schedule_blocks`: folgas/feriados/bloqueios por barbeiro ou da barbearia inteira (`barber_id` nulo)
  - RLS: só a equipe lê; barbeiro edita o próprio expediente/folgas, admin edita tudo (bloqueio geral só admin). GRANTs explícitos
  - `appointments`: `criado_por`, `status_alterado_por`, `status_alterado_em` (auditoria)
  - `horarios_disponiveis(servico, de, até, barbeiro?)`: slots em passos da **duração do serviço** a partir da abertura e do fim do almoço,
    descontando agendamentos, folgas e bloqueios; 1 linha por (horário, barbeiro livre); não expõe dados de outros clientes
  - `agendar_horario`: cliente para si / equipe para qualquer cliente; barbeiro nulo = sem preferência (escolhe o livre com menos
    agendamentos no dia); modo `pacote` (exige crédito válido **na data** — mensagem distingue "sem saldo" de "vence antes"),
    `avulso` ou `auto`; pacote usado = o que vence primeiro; trava o cliente, recusa sobreposição do próprio cliente e
    converte corrida pelo mesmo horário (exclusion constraint) em "acabou de ser ocupado"
  - `cancelar_agendamento` (cliente: só o próprio, até 2 h antes; equipe: sempre) e `finalizar_agendamento` (equipe: concluir/falta,
    só a partir do dia do atendimento)
  - Créditos continuam nos triggers de `appointments` (inalterados): agendar **reserva**, concluir **consome** + log `consumo`
    (pacote vira `concluido` ao zerar), cancelar/faltar **libera**
  - `listar_barbeiros` devolve `atende` (tem expediente). Patch cria expediente padrão (ter–sáb 09–19, almoço 12–13) para quem não tem
- ✅ `/app/agendar` (fluxo guiado pela URL, funciona com o Voltar): serviço (com "Usar crédito do pacote — restam X" ou preço avulso)
  → barbeiro específico ou **Sem preferência** → dia/horário (cliente com crédito só vê datas até o vencimento do pacote)
  → se os dois estão livres: "Os dois barbeiros estão livres neste horário. Com quem você prefere?" (um deles ou qualquer um);
  se só um está livre, é atribuído automaticamente → confirmação
- ✅ `/app`: **Próximos horários** com barbeiro, tag Pacote/Avulso e **Cancelar** (até 2 h antes; depois, orienta falar com a barbearia)
- ✅ `/admin/agenda`: dia com setas/seletor de data, filtro **Minha agenda / cada barbeiro / Todos**, cards com horário, cliente (telefone),
  serviço, barbeiro, **[PACOTE]/[AVULSO]**, saldo atual do cliente, observação; ações **Concluir atendimento**, **Não compareceu**,
  **Cancelar** (com confirmação e trava de toque duplo); cancelados recolhidos
- ✅ `/admin/agenda/novo`: busca do cliente + o mesmo assistente (equipe escolhe pacote ou avulso, observação interna, 30 dias à frente)
- ✅ `/admin/agenda/expediente`: expediente semanal por barbeiro (almoço opcional) e folgas/bloqueios (dia inteiro, vários dias ou horas)
- ✅ Navegação da equipe com **Agenda**; card "Agendados hoje" do painel leva à agenda
- ✅ Validação: `typecheck`, `lint`, `next build`; SQL testado em PGlite (banco novo, reexecução, e atualização de um banco da Fase 2)
  com 48 cenários: grade por duração/almoço/folga/feriado, sem preferência, sobreposição, limite por cliente, validade do pacote,
  reserva/liberação/consumo, pacote concluído ao zerar, prazos de cancelamento e RLS de expediente/bloqueios
- ⏳ Teste manual no Supabase real após aplicar o patch (fluxo completo no celular)

### Regras de agenda adotadas (ajustáveis em `schema.sql` → seção Agenda, espelhadas em `src/lib/agenda.ts`)
- Cliente agenda com no mínimo **30 min** de antecedência, vê **14 dias**; equipe agenda a partir de agora, vê 30 dias; limite do banco: 60 dias
- Cliente tem no máximo **3** agendamentos futuros em aberto (equipe não tem limite)
- Cliente cancela até **2 h** antes; depois disso só a equipe
- Bloqueio novo não cancela agendamentos já marcados no período (a equipe cancela manualmente se precisar)

## Fase 4 — Painel do proprietário, PWA e revisão final (✅ concluída em 12/12/2026)
- ✅ Banco (`patches/2026-12-12_painel-rls-revisao.sql`, espelhado no `schema.sql`; rodar **depois** do patch da agenda e **antes** do deploy do código):
  - `appointments.valor_centavos`: preço do avulso congelado no agendamento (trigger `appointments_validar`), backfill dos avulsos existentes
  - `painel_financeiro(inicio, fim)` (**só admin**): receita de pacotes (por `data_pagamento`, com quebra por forma de pagamento) x avulsos concluídos
  - `valores_pacotes(cliente)` (admin ou o próprio cliente) e `observacoes_agendamentos(ids)` (só equipe)
  - `pg_cron` agenda `expirar_pacotes_vencidos()` às 00:05 de São Paulo, se a extensão estiver habilitada
- ✅ `/admin` (painel):
  - **Hoje**: agendados (a fazer) x concluídos (+ faltas), quebra por barbeiro com medidor, próximos horários do dia e
    **lembretes para amanhã**, cada um com botão de WhatsApp (mensagem de lembrete pronta)
  - **Este mês**: pacotes ativos (sem contar vencidos), **clientes com 1 serviço restante** (soma dos pacotes ativos do cliente;
    reserva conta como restante, marcado "já agendado") com WhatsApp de **renovação**, pacotes que **vencem em 7 dias** com WhatsApp de aviso
  - **Receita recebida no mês** (pacotes x avulsos, % e formas de pagamento) — renderizada só para admin; o banco também recusa barbeiro
- ✅ WhatsApp (`src/lib/whatsapp.ts` + `components/ui/whatsapp.tsx`): `https://wa.me/55...?text=` com mensagens de lembrete, renovação,
  vencimento e contato; aparece no painel, em cada card da agenda e no perfil do cliente (renovação quando resta ≤ 1 serviço)
- ✅ PWA:
  - Banner discreto de instalação na área do cliente: `beforeinstallprompt` (Android/Chrome/Edge) com botão **Instalar**;
    iOS/iPadOS com instruções **Compartilhar → Adicionar à Tela de Início**; some se instalado; "Agora não" silencia por 30 dias
  - **Operações críticas exigem conexão**: faixa "Sem conexão" global; `BotaoEnviar` (agendar, vender, pré-cadastro, modelos,
    expediente), baixa rápida, desfazer, estornar, concluir/falta/cancelar e cancelamento do cliente ficam travados offline
    (`useOnline`) e checam `navigator.onLine` antes de chamar o servidor. O Service Worker ignora tudo que não é GET: não há fila
    nem replay offline, então o saldo só muda com o servidor confirmando (baixa continua idempotente por `request_id`)
- ✅ Revisão de RLS/privilégios (ver tabela abaixo)
- ✅ README: guia de produção (Vercel + Supabase) com checklist pós-deploy
- ✅ Validação: `typecheck`, `lint`, `next build` sem erros; SQL testado em PGlite (banco novo + patch 2×, e atualização de um banco da
  Fase 3) com ~80 cenários: faturamento por papel, colunas protegidas, escrita direta negada para cliente/barbeiro/admin,
  isolamento entre clientes, e regressão dos fluxos por RPC (agendar, cancelar, baixa, estorno, venda)
- ⏳ Aplicar o patch no Supabase real e fazer o checklist do README no celular
- ⏳ Recuperação de senha
- ⏳ Notificações automáticas (Web Push / API do WhatsApp) — hoje o envio é manual pelo botão
- ⏳ Relatório por período (hoje o painel mostra o mês corrente)

### Revisão de segurança (RLS + privilégios) — 12/12/2026
| Regra | Como é garantida |
|---|---|
| Cliente nunca altera saldo | `client_packages`, `client_package_credits`, `appointments` e `package_usage_logs` **sem INSERT/UPDATE/DELETE** para `authenticated` (equipe inclusive). Toda escrita é por RPC `security definer` que valida dono, saldo e horário |
| Cliente não vê dados de outro | RLS por `app_profile_id()` em perfis, pacotes, créditos, agendamentos e histórico; barbeiros via `listar_barbeiros` (só nome); horários via `horarios_disponiveis` (sem dados de clientes) |
| Barbeiro não vê faturamento | `client_packages.valor_pago_centavos` e `appointments.valor_centavos` **fora do GRANT de colunas**; receita só por `painel_financeiro` (admin) e valor por cliente só por `valores_pacotes` (admin ou o próprio cliente). Barbeiro continua vendendo pacote (informa o valor, não lê o histórico) |
| Notas internas | `appointments.observacao` e `package_usage_logs.observacao` fora do GRANT (o cliente lia a nota do próprio agendamento pela API); equipe lê por `observacoes_agendamentos` / `historico_servicos` |
| Histórico imutável | sem escrita pela API e sem DELETE de pacote/agendamento (antes o admin podia apagar pacote, e o `on delete cascade` levava o histórico junto) |
| Já estava ok | roles só pelo admin (`profiles_guard`), `services` só admin, `anon` só lê serviços ativos e `consultar_convite`, expediente/folgas por dono ou admin |

**Atenção ao criar colunas** em `client_packages`, `appointments` ou `package_usage_logs`: inclua-as no `grant select (...)` do schema/patch, senão a API não as lê.
Correções de dados pelo admin agora são pelas telas (estorno, cancelamento) ou pelo SQL Editor.

## Decisões em aberto ❓
- ❓ **Falta (`nao_compareceu`) consome crédito?** Hoje a reserva é **liberada** (crédito volta). Mudar em `appointments_movimentar_creditos` se a barbearia preferir cobrar.
- ❓ Antecedência mínima para agendar: adotado 30 min (cancelar: 2 h, conforme pedido). Confirmar com a barbearia.
- ❓ Notificar o barbeiro quando um cliente agenda/cancela (push/WhatsApp automático).
- ❓ Receita de pacotes conta pela `data_pagamento`, incluindo cadernetas migradas com pagamento no mês. Ok, ou excluir migrações?
- ❓ "1 serviço restante" conta o crédito já reservado como restante (o último atendimento ainda vai acontecer). Ok?
- ❓ Barbeiro deixou de ver o valor pago dos pacotes no perfil do cliente (só o admin vê). Ok?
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
| 12/12/2026 | `patches/2026-12-12_agenda-online.sql`: tabelas `barber_hours` e `schedule_blocks` (RLS + GRANTs), `appointments.criado_por/status_alterado_por/status_alterado_em`, `listar_barbeiros` com `atende`, RPCs `horarios_disponiveis`, `agendar_horario`, `cancelar_agendamento`, `finalizar_agendamento`, expediente padrão para a equipe |
| 12/12/2026 | `patches/2026-12-12_painel-rls-revisao.sql`: `appointments.valor_centavos` (+ backfill), RPCs `painel_financeiro`, `valores_pacotes`, `observacoes_agendamentos`; escrita direta revogada em pacotes/créditos/agendamentos/histórico (policies de escrita removidas); privilégio por coluna escondendo valores e observações internas; job `pg_cron` de expiração |
