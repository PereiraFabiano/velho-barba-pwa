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
- ✅ CRUD de serviços (admin) — ver "Ajustes pós-apresentação" (16/12/2026)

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
- Cliente agenda com no mínimo **30 min** de antecedência; equipe, a partir de agora. Ambos agendam o **ano todo (365 dias)** — *antes: 14/30 dias (13/12/2026)*
- Cliente tem no máximo **60** agendamentos futuros em aberto (equipe não tem limite) — *antes: 3*
- Cliente sem crédito válido na data (sem pacote, sem saldo ou depois do vencimento) agenda como **avulso**; ao renovar, `vender_pacote` abate esses horários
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

## Ajustes operacionais pré-testes (✅ concluído em 13/12/2026)
- ✅ Banco (`patches/2026-12-13_ano-todo-renovacao-feriados.sql`, espelhado no `schema.sql`; rodar **depois** do patch da Fase 4):
  - `horarios_disponiveis`: horizonte 60 → **365 dias**; `agendar_horario`: limite do cliente 3 → **60** horários futuros
  - **Reserva sem crédito**: cliente sem pacote, sem saldo do serviço ou com data depois do vencimento agenda como **avulso**
    (antes era barrado no modo pacote). A equipe que escolhe "pacote" explicitamente continua recebendo o motivo
  - **Abatimento na renovação**: `vender_pacote` chama `vincular_agendamentos_ao_pacote` (interna, sem EXECUTE para a API):
    agendamentos `agendado`, avulsos e futuros do cliente, do mais próximo ao mais distante, viram `pacote` enquanto houver saldo
    do serviço e a data estiver na validade; o crédito é reservado pelo trigger. `appointments_validar` só aceita essa transição
    (avulso → pacote, em aberto, mesmo cliente/serviço, pacote ativo do cliente; zera `valor_centavos`); pacote → avulso continua proibido.
    `appointments_movimentar_creditos` dispara também em `update of client_package_id`
  - **Feriados nacionais 2026–2028** (10 por ano, Sexta-feira Santa calculada) em `schedule_blocks` como "Feriado: Nome",
    barbearia inteira, dia todo em SP. A carga fica registrada em `feriados_nacionais_carga`: reexecutar o script não duplica
    nem recria feriado desbloqueado; não lança se já houver bloqueio geral cobrindo o dia (ex.: "Natal" criado à mão)
  - RPC `desbloquear_dia(bloqueio, dia, barbeiro?)`: admin libera o dia para todos; barbeiro abre **só a própria agenda**
    (o bloqueio geral vira um bloqueio por barbeiro para os demais). Num bloqueio de vários dias, só o dia escolhido é liberado
- ✅ `/admin/agenda` virou **planner** (estilo Google Agenda): visões **Dia / Semana / Mês** (sem escolha: celular abre no dia,
  notebook na semana — troca por CSS); **cor fixa por barbeiro** (ordem por nome: âmbar, azul, esmeralda...) nos filtros/legenda
  e nos blocos; grade com expediente, almoço, bloqueios, agendamentos (cliente, serviço, PACOTE/AVULSO) e **espaços livres
  clicáveis** → `/admin/agenda/novo` pré-preenchido com data, hora e barbeiro (o assistente confere se o serviço cabe);
  linha do "agora"; dias bloqueados com faixa do motivo e botão **Desbloquear dia** / **Abrir minha agenda**; no dia, os cards
  com ações continuam abaixo da grade (clicar num bloco leva ao card). Filtro padrão agora é **Todos**
- ✅ `/app/agendar` e `/admin/agenda/novo`: datas do ano inteiro em janelas de 14 dias (setas + "Ir para a data");
  aviso "Sem crédito de pacote disponível para esta data — será agendado como avulso. Se você renovar seu pacote antes,
  o horário será abatido automaticamente."; cliente com pacote de prazo vê até quando o crédito vale
- ✅ `/app`: mostra os 5 próximos horários e recolhe o resto; perfil do cliente avisa quantos horários a venda abateu
- ✅ `/admin/agenda/expediente`: feriados nacionais recolhidos numa lista própria (removíveis pelo admin)
- ✅ Validação: `typecheck`, `lint`, `next build`; SQL testado em PGlite (banco novo + schema/patch reexecutados, e atualização de
  um banco da Fase 4) com 34 cenários: feriados (contagem, datas, idempotência, desbloqueio geral/por barbeiro/um dia de vários,
  permissões), agenda a 6 meses e horizonte de 365 dias, avulso sem crédito/depois do vencimento, conversão automática na venda
  (ordem, saldo parcial, validade, serviço fora do pacote, cancelados, pacote já expirado), reserva liberada ao cancelar,
  transições proibidas e limite de 60
- ⏳ Aplicar o patch no Supabase real e testar o planner no notebook e no celular

## Ajustes pós-apresentação ao proprietário (✅ concluído em 16/12/2026)
- ✅ Banco (`patches/2026-12-16_servicos-caixa-cadeiras-calendario.sql`, espelhado no `schema.sql`; rodar **depois** do patch de 13/12 e **antes** do deploy do código):
  - `remover_servico` (admin): **exclui** se o serviço nunca foi usado (modelos, pacotes vendidos, agendamentos, histórico); senão **desativa** (`ativo = false`).
    `vender_pacote` por modelo passa a ignorar serviços desativados
  - `appointments`: `preco_tabela_centavos` (preço do dia), `valor_centavos` (valor combinado), `valor_cobrado_centavos` e `forma_pagamento`
    (na conclusão). CHECK `appointments_cobranca_ck`: pacote sem valores; cobrança só em avulso concluído. Colunas **fora** do GRANT por coluna.
    Backfill: avulsos antigos recebem tabela = valor congelado; concluídos antigos, cobrado = valor congelado
  - `agendar_horario(..., p_valor_centavos)`: equipe ajusta o valor do avulso (cliente recebe 42501); ignorado se virar pacote
  - `finalizar_agendamento(..., p_valor_cobrado_centavos, p_forma_pagamento)`: avulso grava o cobrado (padrão = combinado) e a forma;
    pacote recusa valor/forma (crédito é consumido). Assinaturas antigas removidas (`drop function`)
  - `valores_agendamentos_abertos(ids)` (equipe): valor combinado **só de avulsos em aberto** — pré-preenche a conclusão sem expor receita
  - `caixa_extrato` / `caixa_resumo` (**só admin**, até 366 dias): regime de caixa = avulsos concluídos (valor cobrado, data do atendimento)
    + pacotes pela `data_pagamento`. Crédito de pacote consumido **não** é entrada. `painel_financeiro` passa a usar o valor cobrado
  - `desempenho_cadeiras` (**só admin**): minutos de cadeira (concluídos de pacote e avulso + baixas rápidas não estornadas) x capacidade
    (expediente de cada dia, sem almoço, descontando folgas/bloqueios/feriados via `tstzmultirange`), total, pacote x avulso e por serviço
  - `resumo_mes_agenda(ano, mês, barbeiro?)` (equipe): status do dia — `bloqueado` (feriado, folga total, sem expediente),
    `lotado` (expediente sem horário livre) ou `livre`, na grade do serviço mais curto; dias passados sem a regra do "agora"
- ✅ `/admin/servicos` (leitura para a equipe; escrita só admin): lista com preço/duração e switch ativo, `/novo` e `/[id]` (nome, preço avulso,
  duração com atalhos 30/45/60/90, ativo/inativo), uso do serviço e botão **Excluir/Desativar** com explicação do histórico preservado.
  Links no Painel e em Pacotes. Agendamento, construtor de pacotes e grade leem `services` ao vivo (duração nova vale na hora)
- ✅ Avulso: `/admin/agenda/novo` mostra **Valor do atendimento** pré-preenchido com a tabela (editável); **Concluir atendimento** de avulso
  abre valor cobrado (pré-preenchido com o combinado, mostra o desconto) + **Pix / Dinheiro / Crédito / Débito**; pacote continua em 1 toque
- ✅ `/admin/financeiro` (aba na barra **só para admin**; a página redireciona o barbeiro e as RPCs recusam):
  período **Dia (hoje, padrão) / Semana / Mês**, setas e data específica; aba **Caixa** — cards Total de entradas, Avulsos (com descontos),
  Pacotes pagos e Ticket médio, barras por forma de pagamento, extrato cronológico (Avulso x Venda de pacote, cliente, profissional,
  forma, valor e preço de tabela riscado quando houve desconto); aba **Desempenho por cadeira** — ocupação "6h 30min / 9h 00min — 72%"
  na cor fixa do barbeiro, atendimentos, pacote x avulso e quebra por serviço
- ✅ `/admin/agenda`: **mini-calendário** do mês na lateral (md+) e recolhível no topo (celular), setas de mês e "Hoje", cores
  branco (livre) / laranja (lotado) / vermelho (bloqueado) com legenda e dica por dia; respeita o filtro de barbeiro; clicar leva o planner à data
- ✅ Logotipo oficial: `design/logotipo-velho-barba.ai` (PDF compatível, fora do `public/`) → versão branca recortada em
  `public/logo-velho-barba.svg` (login, cadastro, convite, cabeçalhos) e `scripts/icon.svg` (fundo zinc-950) → `npm run icons`
  regenerou favicon, apple-touch e ícones do manifest. Service Worker v2 (descarta os ícones antigos em cache)
- ✅ Validação: `typecheck`, `lint`, `next build`; SQL testado em PGlite (banco novo com schema/patch reexecutados e atualização de um
  banco de 13/12) com 78 cenários: exclusão x desativação, grade com duração nova, venda por modelo com serviço inativo, valor combinado,
  desconto e forma na conclusão, pacote fora do caixa (mas dentro da cadeira), caixa por forma/ordem/período, RLS financeiro
  (barbeiro, cliente e anon barrados; colunas novas ilegíveis), capacidade com almoço/bloqueio/feriado, mini-calendário
  (feriado, domingo, lotado por barbeiro e no "Todos", folga, cancelamento)
- ⏳ Aplicar o patch no Supabase real e testar no celular (conclusão de avulso, financeiro, mini-calendário, ícone instalado)

## Calendário mensal no agendamento (✅ concluído em 16/12/2026)
- ✅ RPC `resumo_mes_cliente(ano, mês, serviço, barbeiro?)` (`authenticated`, security definer): devolve **só** `(data, status)` —
  `disponivel` / `lotado` / `bloqueado` — na mesma grade de `horarios_disponiveis` (duração do serviço, expediente, almoço,
  bloqueios/feriados, agendamentos em aberto, antecedência de 30 min para cliente). Dia passado e fora da janela de 365 dias = `bloqueado`.
  Sem contagens, nomes ou motivo do bloqueio. Recusa anon, perfil inativo, mês inválido e serviço inexistente/inativo
- ✅ Passo 3 "Quando?" do assistente (`/app/agendar` e também `/admin/agenda/novo`, que usa o mesmo componente): a faixa de 14 dias +
  seletor de data virou **calendário mensal** (`components/agenda/calendario-agendamento.tsx`, padrão visual do mini-calendário da agenda):
  setas `< >` limitadas ao mês atual e ao último mês da janela; dia disponível em branco (âmbar quando selecionado), lotado em laranja e
  bloqueado em vermelho (desabilitados), passado/fora da janela apagado; legenda Disponível / Lotado / Bloqueado.
  Abre no **primeiro dia disponível** do mês (sem mês na URL e mês atual sem vaga, avança até 2 meses) com os horários logo abaixo.
  Estado na URL: `?mes=AAAA-MM&data=AAAA-MM-DD` (parâmetro `de` e `DIAS_POR_JANELA` removidos)
- ✅ Validação: `typecheck`, `lint`, `next build`; SQL em PGlite (31 cenários): banco novo com schema/patch reexecutados e atualização do
  banco do último commit; coerência `disponivel` ⇔ `horarios_disponiveis` (mês atual e próximo, 3 serviços, Rafael/Diego/Sem preferência,
  cliente e equipe); ontem, Natal, Ano-novo, domingo, segunda (Rafael fechado x Diego aberto), folga só de um barbeiro, bloqueio geral e
  parcial, dia 366, lotado por barbeiro e no "Sem preferência", cancelamento reabrindo o dia, serviço de 2h, segurança
- ✅ `patches/2026-12-16_servicos-caixa-cadeiras-calendario.sql` estava corrompido (só a palavra "faça") e foi **recriado a partir do
  `schema.sql`**. Conferido em PGlite: banco do commit `8d7ccd9` + este patch (2x) + o do calendário (2x) fica idêntico a um banco novo
  pelo `schema.sql` (funções, colunas, constraints, triggers, comentários e GRANTs de tabela/coluna/execução) e o backfill funciona
- ⏳ Aplicar no Supabase real, nesta ordem: `2026-12-16_servicos-caixa-cadeiras-calendario.sql` → `2026-12-16_calendario-agendamento-cliente.sql`; testar no celular

## Tela inicial do cliente simplificada (✅ concluído em 16/12/2026)
- ✅ `/app` virou um **hub**: botão **Agendar horário** em destaque logo abaixo do cabeçalho (some ao atingir o limite de
  `MAX_AGENDAMENTOS_CLIENTE`, com aviso) + 3 atalhos com ícone grande (`components/cliente/botao-agendar.tsx`, `Atalho` em `app/app/page.tsx`):
  **Agendamentos futuros** (badge com a quantidade + "N marcados · próximo: amanhã às 09:00"), **Meu(s) pacote(s)**
  ("1 ativo · 2 créditos disponíveis" ou "Nenhum pacote ativo · ver serviços avulsos") e **Histórico**. A home só consulta
  pacotes e próximos horários (histórico e barbeiros saíram dela)
- ✅ Telas dedicadas com `< Início`: `/app/horarios` (lista com cancelamento, 10 visíveis + "Ver todos", atalho discreto "Agendar"),
  `/app/pacotes` (cards com barras de créditos, ou serviços avulsos quando não há pacote ativo) e `/app/historico` (`ListaHistorico`)
- ✅ `/app/agendar` no limite de horários aponta para `/app/horarios`; o redirect após agendar continua em `/app?aviso=agendado`
- ✅ Passo 3 ("Quando?"): calendário limitado a `max-w-sm` e centralizado no celular; a partir de `md` fica numa coluna de 20rem
  (fixa ao rolar) **ao lado** dos horários
- ✅ Sem mudança no banco. Validação: `typecheck`, `lint`, `next build`

## Ajustes após os primeiros testes no celular (✅ concluído em 16/12/2026)
- ✅ **`< Início` em todas as telas internas da equipe** (`VoltarEquipe` em `components/ui/voltar.tsx`): agenda, clientes, pacotes,
  serviços, financeiro e subpáginas. Quando já havia voltar contextual, ele fica ao lado: `< Início · < Clientes`, `< Início · < Agenda`
- ✅ **Sessão persistente no PWA**:
  - `lib/supabase/cookies.ts`: cookies de sessão com `maxAge` de **1 ano**, `path: '/'`, `SameSite=Lax`, `Secure` em produção, aplicados
    no browser, no servidor e no proxy. O `@supabase/ssr` ignora o `maxAge` de `cookieOptions` (grava 400 dias), então o `setAll`
    força 1 ano em toda gravação — remoções (`maxAge: 0`, logout) passam intactas. `httpOnly` continua `false` (o browser chama RPCs)
  - Manifest já tinha `start_url: '/'`; `/` manda para `/app` ou `/admin` pelo role, e sem sessão para `/login`
  - O proxy renova o token a cada navegação com `auth.getClaims()` (chama `getSession()`, que renova o access token vencido com o
    refresh token e regrava os cookies). Mantido em vez de `getUser()`: mesma renovação, sem 1 ida extra ao Auth por página
  - `/login` com sessão ativa redireciona **no servidor** para `/app` ou `/admin` (ou para o `next` se for da área do usuário),
    além do redirecionamento que o proxy já fazia
  - ⚠️ Fora do código: o Supabase Auth não pode ter **Time-box** nem **Inactivity timeout** de sessão (Authentication → Sessions);
    no iPhone o app instalado tem cookies separados do Safari, então é preciso logar **uma vez dentro do app** depois de instalar
- ✅ **Fluidez do agendamento** (`/app/agendar` e `/admin/agenda/novo`), passo 3 "Quando?" agora no navegador
  (`components/agenda/escolha-horario.tsx`):
  - Tocar num dia **não recarrega a página**: o dia acende na hora e os horários vêm do cache ou mostram um esqueleto
  - Cache em memória por `serviço + barbeiro + dia/mês` (60 s; a confirmação continua conferindo no servidor). Ao abrir o passo, os
    horários do **mês inteiro** são buscados numa só chamada (`horarios_disponiveis` de 1º ao último dia) e o resumo do **mês seguinte**
    é pré-carregado: alternar entre dias e meses já vistos é instantâneo. Confirmar um agendamento limpa o cache
  - URL acompanha por `history.replaceState` (`?mes&data`): recarregar ou voltar cai no mesmo dia
  - Horário tocado vira botão âmbar com spinner e os demais travam (sem toque duplo) até o passo seguinte abrir;
    serviço/barbeiro/desempate mostram spinner no lugar da seta (`useLinkStatus`, `components/agenda/indicador-link.tsx`)
  - Erro de rede: aviso com **Tentar de novo** (erro logado com `code`/`message`)
- ✅ **`/admin/agenda` com `useTransition`** (`components/agenda/transicao.tsx`): mini-calendário, setas, "Hoje", filtros de barbeiro,
  Dia/Semana/Mês e o seletor de data navegam numa transição — o item tocado acende **na hora** (destaque otimista), o planner
  esmaece com o selo "Carregando..." e a tela atual continua visível até a próxima chegar (sem cair no fallback do Suspense)
- ✅ Sem mudança no banco. Validação: `typecheck`, `lint`, `next build`; smoke test do build (`/` e áreas logadas → `/login`, manifest com `start_url: '/'`)
- ⏳ Testar no celular: sessão após fechar/reabrir o app, troca de dias no agendamento e no planner

## Testes no iPhone: agendamento instantâneo e menu do cliente (✅ concluído em 16/12/2026)
- ✅ **Cabeçalho do cliente** (`components/cliente/cabecalho-cliente.tsx`; o admin segue com `components/cabecalho.tsx`):
  - Sem botão "Sair" exposto (evita logout sem querer). Sem "Fechar": PWA no iOS/Android não fecha a janela por JS
  - `Olá, Nome ▾` é um botão que abre um menu cascata: **Meu cadastro** e **Sair da conta** (fecha ao tocar fora/Esc)
  - Sair pede confirmação num `<dialog>` modal ("Deseja efetuar o logout? ...") com **Cancelar** (destaque, foco inicial) e
    **Sim, sair da conta** (POST em `/auth/sair`); tocar no fundo também cancela
  - Logo clicável → `/app`
- ✅ **`/app/cadastro` (Meu cadastro)**: nome e celular editáveis, e-mail só leitura (é o login). Server Action
  `atualizarMeuCadastroAction` (`lib/actions/perfil.ts`, Zod `meuCadastroSchema`) faz `update` direto em `profiles`:
  **o RLS já permitia** (`profiles_update`: `auth_user_id = auth.uid()` + GRANT de UPDATE; o trigger `profiles_guard` impede
  mudar role/vínculo/convite/ativo) — **sem mudança no banco**. Atualização sem linha afetada é logada, não vira "sucesso"
- ✅ **`/app/agendar` todo no navegador** (`components/cliente/agendar-cliente.tsx`):
  - Serviços, barbeiros e créditos chegam **uma vez** (`app/app/agendar/dados.ts`); Serviço → Barbeiro → Quando → (desempate) →
    Confirmar são só estado local, sem `router.push` nem servidor. "Trocar" no resumo volta ao passo sem recarregar
  - Passo "Quando?": `EscolhaHorario` ganhou o **modo local** (`aoEscolherHorario`): sem dados iniciais, busca
    `resumo_mes_cliente` (pulando até 2 meses lotados) e `horarios_disponiveis` pelo cliente Supabase do navegador, com o
    cache em memória por `serviço + barbeiro + mês/dia` e esqueleto. Voltar ao passo reabre o mesmo dia a partir do cache
  - Confirmação local (crédito válido na data → pacote; senão avulso) e a única gravação: `agendarAction` → `agendar_horario`
    ("Agendando...", redireciona para `/app?aviso=agendado`). A equipe (`/admin/agenda/novo`) segue com o assistente por URL
  - Cada passo empilha `?etapa=N` no histórico (`pushState`, sem navegação do Next): o Voltar do Android e o gesto de voltar
    do iPhone recuam um passo em vez de sair da tela; recarregar no meio volta ao passo 1
  - Regras de crédito do assistente extraídas para `lib/creditos-agendamento.ts` (servidor e navegador usam as mesmas)
- ✅ **Abertura imediata**: botão "Agendar horário" com `prefetch={true}`. Como o projeto usa `partialPrefetching`, leitura sem
  cache encerra o prefetch: os dados do assistente usam `'use cache: private'` (`stale` 60 s, só desta sessão, nunca no cache
  do servidor). Agendar e cancelar chamam `revalidatePath('/app', 'layout')`, limpando o cache do roteador (saldo novo na hora)
- ✅ Sem mudança no banco. Validação: `typecheck`, `lint`, `next build`; smoke test do build (`/app/agendar`, `/app/cadastro` → `/login`)
- ⏳ Testar no iPhone: troca de passos, voltar por gesto, prefetch ao abrir, menu do nome, modal de sair e salvar cadastro

## Módulo administrativo instantâneo (✅ concluído em 17/12/2026)
- ✅ **Arquitetura**: Painel, Agenda, Clientes, Pacotes, Financeiro e Agendar cliente viraram **casca estática + componente
  cliente**. O servidor só confere sessão e role no layout; os dados vêm do Supabase pelo navegador (RLS e RPCs de sempre):
  - `lib/cache-consultas.ts`: cache em memória (`useConsulta`, `precarregar`, `recarregarAtivas`). Mostra o que já tem na hora e
    **sempre atualiza por trás** ao abrir, trocar de filtro ou voltar ao app; erro de consulta nunca vira lista vazia
  - `lib/consultas-equipe.ts`: as consultas da equipe num lugar só. Ações (concluir, faltar, desbloquear...) chamam `recarregarAtivas()`
- ✅ **Barra inferior** (`nav-equipe.tsx`): `prefetch={true}`, aba acende no toque (`useTransition`), fio âmbar no topo enquanto
  troca e dados das outras abas pré-carregados — sem tela de "Carregando..."
- ✅ **Agenda** (`components/agenda/agenda-equipe.tsx`): barbeiro, data, setas e Dia/Semana/Mês são estado local espelhado na URL
  (`navegacao-local.tsx`, no lugar de `transicao.tsx`). Cache por visão + período com os dois barbeiros: filtrar barbeiro não busca nada
- ✅ **Financeiro** (`components/admin/financeiro.tsx`): destaque na hora, esqueleto só nos cards, cache por período. Barbeiro é
  mandado ao Painel e as RPCs continuam recusando quem não é admin (42501)
- ✅ **Assistente único** (`components/agenda/assistente.tsx`) para `/app/agendar` e `/admin/agenda/novo` (substitui
  `agendar-cliente.tsx` e o assistente por URL): na equipe há antes o passo Cliente (busca local por nome/telefone) e os créditos
  são buscados sem travar a troca de passo. Horário tocado na grade vai direto à confirmação, ou avisa se não couber o serviço
  - Ao sair da tela o assistente zera: o Next guarda telas escondidas com o estado, e ele poderia reabrir no último passo
- ✅ **iPhone**: `< Início` encoberto. O Next só volta ao topo se o início da página não estiver "visível", e contava como visível
  a área atrás do cabeçalho fixo → `scroll-padding-top` no `html`. O cabeçalho fixo (equipe e cliente) também respeita o notch
- ✅ Cabeçalho fixo acima da grade da agenda (os blocos passavam por cima dele ao rolar). `connection()` no layout da equipe:
  a sessão só é lida na visita, não no prefetch
- ✅ Agenda e Financeiro no celular: setas e título em linha própria (o seletor Dia/Semana/Mês encobria a seta e a data)
- ✅ Sem mudança no banco. Validação: `typecheck`, `lint`, `next build` e roteiro no Chrome (390×844, notch simulado) contra um
  **Supabase simulado** com 400 ms por consulta: abas, filtros, financeiro, assistente (equipe e cliente), concluir/falta, voltar, falha de rede
- ⏳ Testar no iPhone com os dados reais: troca de abas, gesto de voltar no assistente e `< Início` em todas as telas

## Produtos, caderneta mensal, financeiro e cadastro direto (✅ concluído em 17/12/2026)
- ✅ Banco (`patches/2026-12-17_produtos-caderneta.sql`, espelhado no `schema.sql`): `products`, `product_sales`,
  `product_sale_items`, `tab_entries`, `tab_payments` e `appointments.na_caderneta`, com RLS, GRANTs e RPCs idempotentes por `request_id`
- ✅ **Produtos e bebidas** (`/admin/produtos`): criar, editar, ativar/desativar e excluir (com histórico, só desativa).
  Venda em 2 toques (item → forma de pagamento) no Painel, na ficha e ao concluir atendimento; valor e desconto editáveis
- ✅ **Caderneta** na ficha do cliente: saldo, extrato, `+ Produto / Bebida`, `+ Serviço`, exclusão (só admin), recebimento total,
  parcial ou com desconto (data de hoje ou anterior) e extrato no WhatsApp. O cliente vê o saldo e os itens em `/app/caderneta`
- ✅ **Concluir avulso** com "Lançar na caderneta (pagar depois)", na Agenda e no Painel (botão **Concluir** e lista "Aguardando conclusão")
- ✅ **Financeiro**: mini-calendário com ponto nos dias com entrada, divisão Avulsos / Produtos e bebidas / Pacotes / Cadernetas
  recebidas, e aba **A receber** com o total e os clientes em aberto
- ✅ **Cadastro e convite** entram direto em `/app`; textos de confirmação de e-mail removidos
- ✅ Validação: `typecheck`, `lint`, `next build`; 176 verificações em PGlite (banco novo e atualizado pelo patch) e roteiro no
  Chrome (390×844 e 1280×900) contra um Supabase simulado sobre o schema real
- ⏳ Aplicar o patch no Supabase e conferir no celular com os dados reais

## Bloqueios pela agenda e despesas no financeiro (✅ concluído em 21/12/2026)
- ✅ **Agenda (Dia e Semana)**: tocar num horário livre abre "Novo Agendamento" (data, hora e barbeiro já preenchidos) ou
  "Bloquear Horário"; tocar no cabeçalho do dia (Semana) ou da coluna do barbeiro (Dia) abre "Bloquear Dia Inteiro" (um barbeiro
  ou todos, com aviso e lista dos agendamentos ativos) e "Liberar Dia"; tocar num bloqueio abre "Desbloquear Horário"/"Liberar Dia"
  (num bloqueio geral, o admin pode liberar só para um barbeiro). Mesma tabela e regras de "Expediente e folgas"; barbeiro só mexe
  na própria agenda; dia que já passou não é bloqueado
- ✅ **Despesas** (`patches/2026-12-21_despesas.sql`): "+ Lançar Despesa" (valor, categoria em botões, descrição opcional,
  data, Pix/Dinheiro/Cartão; barbeiro em "Pagamento Barbeiros"), cards **Entradas / Saídas / Resultado** em Dia, Semana e Mês e
  lista de saídas do período com editar e excluir (com confirmação). Se o banco ainda não tiver a tabela, só o bloco de saídas avisa
- ✅ Validação: `typecheck`, `lint`, `next build`; 22 verificações em PGlite (banco novo = antigo + patch, trava de tabela com
  outro formato, RLS por papel, CHECKs) e roteiro no Chrome (390×844 e 1280×900) contra o Supabase simulado
- ⏳ Aplicar o patch no Supabase e conferir no celular

## Senha simples e instalação do app facilitada (✅ concluído em 21/12/2026)
- ✅ **Senha**: mínimo de 6 caracteres, sem exigir letra ou número (pode ser só números), no cadastro e no convite; dica
  "Crie uma senha de pelo menos 6 dígitos (pode ser só números)". O Supabase Auth precisa estar com mínimo 6 e sem exigências
- ✅ **Instalar o app**: cartão grande na tela inicial do cliente (onde ele cai depois do cadastro/convite) e aviso flutuante nas
  outras telas. Android/Chrome: botão "Instalar App na Tela Inicial" (pedido nativo em 1 toque); iPhone/iPad: 2 passos
  (Compartilhar → Adicionar à Tela de Início); navegador do WhatsApp/Instagram: "Abrir no Chrome/Safari" primeiro; Android sem o
  pedido nativo (ex.: Samsung Internet): passo a passo pelo menu ⋮. Nunca aparece com o app instalado; "Agora não" esconde por 7 dias
- ✅ O `beforeinstallprompt` passou a ser escutado em todas as telas: antes, quem abria direto o cadastro/convite perdia o evento
- ✅ Validação: `typecheck`, `lint`, `next build` e roteiro no Chrome simulando Android, navegador do WhatsApp, iPhone,
  Instagram no iPhone e app instalado (cadastro e convite com senha de 6 números)
- ⏳ Conferir num Android e num iPhone de verdade (o pedido nativo e os menus dos navegadores só existem no aparelho)

## Confirmação de agendamentos pelo WhatsApp (✅ concluído em 22/12/2026)
- ✅ **Banco** (`patches/2026-12-22_confirmacao_whatsapp.sql`): `confirmation_token` (gerado também para os agendamentos
  existentes; fora do GRANT por coluna), `confirmed_at`, `reminder_sent_at`; RPCs `consultar_confirmacao`/`responder_confirmacao`
  (sem login), `lembretes_turno`/`marcar_lembrete_enviado` (admin), `lembretes_janela`/`reservar_lembrete`/`liberar_lembrete`
  (cron, service_role); trigger zera confirmação/lembrete se horário ou barbeiro mudar
- ✅ **Página `/confirmar/[token]`**: logo, primeiro nome, data, hora, serviço e barbeiro; "Confirmar horário" (verde, 1 toque) e
  "Cancelar agendamento" (com confirmação; só até 2 h antes, depois orienta falar com a barbearia); status claro se já confirmado,
  cancelado, concluído ou passado; link inválido avisa
- ✅ **Agenda**: check verde nos confirmados (grade, card e legenda)
- ✅ **Lembretes (admin)**: cartão no Painel com pendentes do turno da vez; tela com abas "Hoje à tarde" / "Manhã seguinte",
  status Pendente/Enviado/Confirmado e "Enviar WhatsApp" (abre o `wa.me` com o link mágico e grava `reminder_sent_at` no
  mesmo toque). O barbeiro continua com a lista simples "Lembretes para amanhã" no Painel
- ✅ **Base do automático**: `/api/cron/lembretes` (CRON_SECRET; 08:00 e 18:00 no `vercel.json`), `lib/whatsapp-meta.ts`
  (template com 4 parâmetros + botão URL com o token). Sem as variáveis da Meta, responde "desativado" com o nº de pendentes
- ✅ Validação: `typecheck`, `lint`, `next build`; 46 verificações em PGlite (banco novo = antigo + patch, tokens dos existentes,
  limites 12:59/13:00 e virada do dia, permissões por papel, reserva do cron, regra das 2 h, devolução do crédito do pacote) e
  roteiro no Chrome (painel, lembretes, wa.me, confirmar, cancelar, menos de 2 h, link inválido, check na agenda, barbeiro, cron)
- ⏳ Aplicar o patch no Supabase e cadastrar `CRON_SECRET` na Vercel
- ⏳ Modo automático: aprovar o template na Meta e cadastrar as variáveis (passo a passo no README)

## Decisões em aberto ❓
- ❓ Lembrete enviado e não confirmado: reenviar automaticamente / avisar a equipe perto do horário?
- ❓ Não existem telas de **alterar/redefinir senha**. A regra de 6 dígitos já está pronta para elas (`senhaNova`). Criar?
- ❓ Quem já instalou o app mas abre o site pelo Chrome no Android vê o passo a passo (o Chrome não avisa que já está instalado).
- ❓ Despesa não pode ter data futura (conta agendada só é lançada quando paga). Ok?
- ❓ Bloquear horário cobre o espaço livre tocado (duração do serviço mais curto). Precisa escolher outra duração no modal?
- ❓ Venda de balcão e pagamento de caderneta lançados errado **não têm cancelamento** pela tela. Criar estorno (só admin)?
- ❓ Contas criadas antes de desligar "Confirm email" e nunca confirmadas podem não conseguir entrar: confirmar no painel do Supabase.
- ❓ Avulso entra no caixa pela **data do atendimento** (concluir no dia seguinte não muda o dia da entrada). Ok, ou usar a data da conclusão?
- ❓ Avulso concluído **sem forma de pagamento** (só por chamada direta à RPC; o app exige) aparece como "Não informada" no caixa.
- ❓ Capacidade da cadeira usa o **expediente atual** (mudar o expediente recalcula períodos passados). Guardar histórico de expediente?
- ❓ Mini-calendário usa a grade do **serviço mais curto**: dia "livre" pode não ter espaço para um serviço mais longo.
- ❓ **Falta (`nao_compareceu`) consome crédito?** Hoje a reserva é **liberada** (crédito volta). Mudar em `appointments_movimentar_creditos` se a barbearia preferir cobrar.
- ❓ Antecedência mínima para agendar: adotado 30 min (cancelar: 2 h, conforme pedido). Confirmar com a barbearia.
- ❓ Notificar o barbeiro quando um cliente agenda/cancela (push/WhatsApp automático).
- ❓ Receita de pacotes conta pela `data_pagamento`, incluindo cadernetas migradas com pagamento no mês. Ok, ou excluir migrações?
- ❓ "1 serviço restante" conta o crédito já reservado como restante (o último atendimento ainda vai acontecer). Ok?
- ❓ Barbeiro deixou de ver o valor pago dos pacotes no perfil do cliente (só o admin vê). Ok?
- ❓ Estorno de consumo ligado a agendamento: o crédito volta, mas o agendamento continua `concluido` (histórico preservado). Ok?
- ❓ Baixa rápida registra o barbeiro logado como quem atendeu. Precisa escolher outro barbeiro na hora?
- ❓ **Abatimento na renovação** vincula **todos** os avulsos futuros que cabem no pacote, inclusive os que a equipe marcou como
  avulso de propósito. Se precisar de exceção, criar uma marca "avulso fixo" no agendamento.
- ❓ Agendamento avulso de **hoje** que ainda não aconteceu é vinculado (é futuro); os de horas passadas não. Ok?
- ❓ Cores dos barbeiros seguem a ordem alfabética: um barbeiro novo pode deslocar as cores. Guardar cor no perfil?
- ❓ Unificação de cadastros duplicados (cliente que se cadastrou sozinho antes de receber o convite e já tem histórico).

## Log de alterações do banco
| Data | Mudança |
|---|---|
| 11/12/2026 | Schema inicial (Fase 1) |
| 11/12/2026 | `patches/2026-12-11_corrige-perfil-apos-cadastro.sql`: GRANTs explícitos de tabela (cliente novo caía em `/login?erro=perfil` por `permission denied for table profiles`), `criar_profile_cliente`, trigger do Auth resiliente, RPC `garantir_meu_perfil`, backfill de usuários sem profile |
| 12/12/2026 | `patches/2026-12-12_pacotes-creditos-migracao.sql`: `package_usage_logs.request_id`/`estorno_de`, INSERT direto em logs revogado, `vender_pacote` (vencimento explícito, sem prazo, `p_usados`), RPCs `salvar_modelo_pacote`, `registrar_atendimento`, `estornar_lancamento`, `historico_servicos` |
| 12/12/2026 | `patches/2026-12-12_agenda-online.sql`: tabelas `barber_hours` e `schedule_blocks` (RLS + GRANTs), `appointments.criado_por/status_alterado_por/status_alterado_em`, `listar_barbeiros` com `atende`, RPCs `horarios_disponiveis`, `agendar_horario`, `cancelar_agendamento`, `finalizar_agendamento`, expediente padrão para a equipe |
| 12/12/2026 | `patches/2026-12-12_painel-rls-revisao.sql`: `appointments.valor_centavos` (+ backfill), RPCs `painel_financeiro`, `valores_pacotes`, `observacoes_agendamentos`; escrita direta revogada em pacotes/créditos/agendamentos/histórico (policies de escrita removidas); privilégio por coluna escondendo valores e observações internas; job `pg_cron` de expiração |
| 16/12/2026 | `patches/2026-12-16_servicos-caixa-cadeiras-calendario.sql`: colunas `appointments.preco_tabela_centavos/valor_cobrado_centavos/forma_pagamento` (+ CHECK, backfill, fora do GRANT), `appointments_validar`, `agendar_horario` (+`p_valor_centavos`), `finalizar_agendamento` (+valor/forma), `vender_pacote` (ignora serviço inativo), `painel_financeiro` (valor cobrado), RPCs `remover_servico`, `valores_agendamentos_abertos`, `caixa_extrato`, `caixa_resumo`, `desempenho_cadeiras`, `resumo_mes_agenda` |
| 13/12/2026 | `patches/2026-12-13_ano-todo-renovacao-feriados.sql`: horizonte 365 dias, limite 60 por cliente, avulso quando não há crédito válido, `vender_pacote` + `vincular_agendamentos_ao_pacote` (abatimento automático), transição avulso → pacote nos triggers de `appointments`, tabela `feriados_nacionais_carga` (RLS + GRANT) e carga dos feriados 2026–2028, RPC `desbloquear_dia` |
| 16/12/2026 | `patches/2026-12-16_calendario-agendamento-cliente.sql`: RPC `resumo_mes_cliente(ano, mês, serviço, barbeiro?)` → `(data, status)` para o calendário do agendamento (execute só para `authenticated`) |
| 17/12/2026 | `patches/2026-12-17_produtos-caderneta.sql`: tabelas `products`, `product_sales`, `product_sale_items`, `tab_entries`, `tab_payments` (RLS + GRANTs), `appointments.na_caderneta`, RPCs `remover_produto`, `vender_produtos`, `lancar_caderneta`, `receber_caderneta`, `excluir_lancamento_caderneta`, `caderneta_a_receber`, `resumo_mes_caixa`; ajustes em `finalizar_agendamento`, `painel_financeiro`, `caixa_extrato`, `desempenho_cadeiras`, `historico_servicos`, `remover_servico` e `aceitar_convite` |
| 21/12/2026 | `patches/2026-12-21_despesas.sql`: tabela `expenses` (valor em centavos, CHECKs de categoria/forma/valor/descrição, índice por data), RLS só admin, GRANTs; trava se já existir uma `expenses` com outro formato |
| 22/12/2026 | `patches/2026-12-22_confirmacao_whatsapp.sql`: `appointments.confirmation_token` (único, fora do GRANT), `confirmed_at`, `reminder_sent_at` (no GRANT por coluna), índice parcial por início, trigger `appointments_reiniciar_confirmacao`, RPCs `lembretes_janela`, `lembretes_turno`, `marcar_lembrete_enviado`, `reservar_lembrete`, `liberar_lembrete`, `consultar_confirmacao`, `responder_confirmacao` |
