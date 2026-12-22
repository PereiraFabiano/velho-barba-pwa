@AGENTS.md

# Velho Barba — PWA de agendamento e pacotes

PWA para uma barbearia com 2 barbeiros. Substitui as cadernetas de pacotes e oferece agendamento online para clientes de pacote e avulsos.

## Stack
- **Next.js 16 (App Router)** + TypeScript estrito + Zod 4. Atenção: `middleware` agora é `src/proxy.ts`; `cookies()`, `params` e `searchParams` são assíncronos. **`cacheComponents` está ligado**: todo componente que lê cookies/params/searchParams/Supabase precisa estar dentro de `<Suspense>` (padrão: página/layout síncrono que renderiza um componente async dentro de `<Suspense>`), senão o build falha. `export const dynamic` não é permitido. Ao navegar, o Next **esconde** a página anterior com `<Activity>` em vez de desmontá-la: `<dialog>` aberto com `showModal()` precisa de `close()` na limpeza de um `useLayoutEffect` (ver `components/ui/folha.tsx`), senão o app inteiro fica sem receber cliques. Consulte `node_modules/next/dist/docs/` antes de usar APIs que você não tem certeza.
- **Tailwind CSS 4** (config via `@theme` em `src/app/globals.css`, sem `tailwind.config`) + `lucide-react`.
- **Supabase**: Postgres + Auth (e-mail/senha) + RLS. Clientes via `@supabase/ssr`.
- **PWA**: `src/app/manifest.ts`, ícones em `public/icons/` (gerados por `npm run icons`), `public/sw.js` registrado só em produção.

## Estrutura
```
src/
  app/
    (auth)/login, (auth)/cadastro, (auth)/convite/[token]   # telas públicas de autenticação
    auth/callback/route.ts   # troca ?code= por sessão (links de e-mail do Supabase)
    auth/sair/route.ts       # logout (POST no botão; GET quando o perfil está inativo)
    app/        # área do cliente  (role = client)
    admin/      # área da equipe   (role = barber | admin)
    manifest.ts, offline/
  components/ui/       # componentes visuais reutilizáveis
  lib/supabase/        # client.ts (browser), server.ts (RSC/actions), proxy.ts (refresh de sessão)
  lib/auth.ts          # getCurrentProfile(), requireRole(), rotaInicialPorRole()
  lib/actions/         # Server Actions ('use server')
  lib/format.ts        # moeda, datas, telefone
  lib/validation/      # schemas Zod
  types/database.ts    # tipos do banco (manter em sincronia com supabase/schema.sql)
  proxy.ts
supabase/schema.sql    # fonte da verdade do banco (idempotente onde possível)
supabase/seed.sql      # dados 100% fictícios para desenvolvimento
```

## Convenções
- Código (variáveis, tabelas, colunas) em **português** quando é domínio do negócio (`nome_completo`, `quantidade_usada`); termos técnicos podem ficar em inglês.
- UI 100% em **pt-BR**. Datas `DD/MM/AAAA`, horários `HH:mm`, fuso `America/Sao_Paulo`, moeda `R$` — sempre via `src/lib/format.ts`, nunca formatar à mão.
- **Dinheiro sempre em centavos (integer)** no banco e no código; converter só na exibição/entrada.
- Telefone salvo **normalizado** (só dígitos, com DDI 55: `5511999998888`). O banco normaliza via trigger; o front usa `normalizarTelefone()`.
- Timestamps: `timestamptz` no banco; datas de calendário (pagamento/vencimento) como `date`.
- Validação de entrada **sempre** com Zod no servidor (Server Actions). Validação no client é só UX.
- Mutations pela UI via **Server Actions**; nunca usar a `service_role` no browser. A `SUPABASE_SERVICE_ROLE_KEY` só pode ser usada em código `server-only`.
- Design mobile-first, tema escuro: fundo `zinc-950`, superfícies `zinc-900`, bordas `zinc-800`, destaque `amber-400/500`.
- Autorização: o `proxy.ts` só renova sessão e barra não autenticados; a checagem de **role** acontece nos layouts (`app/app/layout.tsx`, `app/admin/layout.tsx`) via `getCurrentProfile()`. A segurança real é o **RLS**.

## Regras de negócio
1. **Roles**: `client`, `barber`, `admin`. Staff = `barber` + `admin`. Apenas `admin` altera roles, cria barbeiros e serviços.
2. **Perfis pré-cadastrados** (clientes das cadernetas): `profiles.auth_user_id` nulo + `invite_token`. O cliente abre `/convite/[token]`, cria a conta e o trigger `handle_new_user` vincula o perfil (token é apagado após o uso). Usuário já logado usa a RPC `aceitar_convite`.
3. **Serviços**: Cabelo, Barba, Cabelo e Barba — 60 min por padrão, configurável; novos serviços podem ser criados.
4. **Pacotes flexíveis**: um `package_template` tem N `package_template_items` (serviço + quantidade). Venda personalizada é permitida (`client_packages.template_id` nulo).
5. **Validade opcional**: `tem_validade=false` → `data_vencimento` nula, o pacote só encerra quando todos os créditos forem usados. Com validade → `data_vencimento = data_pagamento + validade_dias`.
6. **Snapshot**: ao vender, nome e créditos são copiados para `client_packages`/`client_package_credits` (RPC `vender_pacote`). Editar um modelo **nunca** altera pacotes já vendidos.
7. **Créditos**: `quantidade_usada + quantidade_reservada <= quantidade_total`, nunca negativos. Agendar com pacote **reserva**; concluir **consome** (reserva→usada); cancelar/faltar **libera** a reserva. Quando tudo é usado, o pacote vira `concluido` automaticamente (trigger).
8. **Histórico imutável**: `package_usage_logs` é append-only (sem UPDATE/DELETE). Tipos: `consumo`, `estorno`, `migracao_inicial` (saldo trazido da caderneta).
9. **Agenda**: um barbeiro não pode ter dois agendamentos `agendado` sobrepostos (exclusion constraint `appointments_sem_sobreposicao`). Agendamento `pacote` exige `client_package_id` do próprio cliente; `avulso` exige nulo.
10. **Ninguém escreve direto** em `tab_entries`, `tab_payments`, `product_sales`, `product_sale_items`, `appointments`, `client_packages`, `client_package_credits` e `package_usage_logs` (nem a equipe): toda escrita passa por RPCs `security definer` que validam saldo, dono e horário.
11. **Faturamento só para admin**: `client_packages.valor_pago_centavos` e os valores do avulso em `appointments` (`valor_centavos`, `preco_tabela_centavos`, `valor_cobrado_centavos`, `forma_pagamento`) não são legíveis pela API (privilégio por coluna); use `caixa_extrato` / `caixa_resumo` / `painel_financeiro` / `valores_pacotes` (admin) e `valores_agendamentos_abertos` (equipe, só avulsos em aberto).
12. **Caixa = regime de caixa**: entram avulsos concluídos e pagos na hora (valor efetivamente cobrado), vendas de produtos, pagamentos de caderneta e pacotes pela `data_pagamento`; atendimento que consome crédito de pacote nunca é entrada (mas conta no desempenho da cadeira). Observações internas (`appointments.observacao`, `package_usage_logs.observacao`) idem — equipe lê via `observacoes_agendamentos` / `historico_servicos`.
13. **Produtos e bebidas** (`products`): leitura para autenticados, escrita só `admin`. Venda paga na hora (`vender_produtos`) entra no caixa do dia; nome e preço são copiados para a venda. Produto com histórico é desativado, nunca apagado (`remover_produto`).
14. **Caderneta (conta mensal)**: `tab_entries` (consumo) e `tab_payments` (recebimentos), escrita só por RPC (`lancar_caderneta`, `receber_caderneta`, `excluir_lancamento_caderneta`). O consumo **não** entra no caixa; só o pagamento, na `data_pagamento`. Pagamento parcial abate do item mais antigo para o mais novo. Serviço na caderneta (`appointments.na_caderneta`) conta no desempenho da cadeira. Excluir lançamento: só `admin` e só se nada dele foi pago. Barbeiro lança e recebe, mas só lê itens em aberto; `tab_payments` e `product_sales` são do admin (o cliente vê os próprios recebimentos).
15. **Despesas** (`expenses`, colunas em inglês por decisão do dono): só o `admin` lê e escreve (RLS), valor em centavos, `category` ∈ aluguel/insumos/pagamento_barbeiros/contas_fixas/outros, `payment_method` ∈ pix/dinheiro/cartao (CHECK). Saem do caixa pela `expense_date`; Resultado = entradas − saídas.
16. **Bloqueios pela agenda**: a grade grava na mesma `schedule_blocks` de "Expediente e folgas" (`bloquearRapidoAction`) e libera pela RPC `desbloquear_dia` (que mantém o restante de bloqueios de vários dias ou de outros barbeiros). Bloquear não cancela agendamentos.
17. **Cadastro sem confirmação de e-mail**: "Confirm email" fica desligado no Supabase; `/cadastro` e `/convite` entram direto em `/app`. Senha nova: mínimo de 6, sem exigir letra/número (`senhaNova` em `lib/validation/auth.ts`; o Supabase Auth precisa da mesma configuração).
18. **Instalação do app (PWA)**: `lib/instalacao.ts` escuta o `beforeinstallprompt` desde o layout raiz (o evento dispara uma vez, no carregamento — muitas vezes no `/cadastro` ou `/convite`); `components/instalar-app.tsx` mostra o cartão na tela inicial do cliente e o aviso flutuante nas outras telas dele.
19. **Confirmação pelo WhatsApp**: `appointments.confirmation_token` (link público `/confirmar/[token]`, nunca legível pela API), `confirmed_at` (não muda o status) e `reminder_sent_at` (lembrete enviado). Turnos no banco (`lembretes_janela`, fuso SP): `amanha_manha` = amanhã até 12:59 (enviado à tarde) e `hoje_tarde` = hoje a partir das 13:00 (enviado de manhã). Painel "Lembretes" só admin (`lembretes_turno`/`marcar_lembrete_enviado`); cancelar pelo link segue a regra das 2 h. O cron (`/api/cron/lembretes`, `CRON_SECRET`) usa a `service_role` só em `lib/supabase/servico.ts` e envia por `lib/whatsapp-meta.ts` quando `WHATSAPP_TOKEN`/`WHATSAPP_PHONE_NUMBER_ID` existem, reservando o lembrete antes de enviar (`reservar_lembrete`/`liberar_lembrete`). Mudou horário ou barbeiro: confirmação e lembrete zeram (trigger).

## Comandos
- `npm run dev` — desenvolvimento
- `npm run typecheck` — `next typegen && tsc --noEmit` (rodar antes de concluir qualquer tarefa)
- `npm run lint`
- `npm run icons` — regenera ícones PWA a partir de `scripts/icon.svg`
- Banco: colar `supabase/schema.sql` e depois `supabase/seed.sql` no SQL Editor do Supabase (ou `supabase db reset` com a CLI).

## Ao alterar o banco
- Coluna nova em `client_packages`, `appointments` ou `package_usage_logs` precisa entrar no `grant select (...)` por coluna (schema + patch), senão a API não a lê.
- **Sempre conceda privilégios de tabela explicitamente** (`grant ... to authenticated`) para toda tabela nova. Não dependa dos default privileges do projeto Supabase: sem o GRANT a API responde `permission denied` antes mesmo do RLS.
- Banco já em produção/dev compartilhado: além de atualizar `schema.sql`, crie um script incremental idempotente em `supabase/patches/AAAA-MM-DD_descricao.sql`.
- Nunca trate erro de consulta como "registro inexistente": logue `error.code`/`error.message` (ver `carregarPerfil` em `src/lib/auth.ts`).
Atualize `supabase/schema.sql`, `src/types/database.ts` (ou regenere com `npx supabase gen types typescript`) e as policies de RLS no mesmo commit. Registre a mudança em `PROGRESS.md`.
