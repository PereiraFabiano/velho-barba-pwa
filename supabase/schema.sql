-- =============================================================================
-- Velho Barba — schema do banco (Supabase / PostgreSQL 15+)
-- Rodar inteiro no SQL Editor do Supabase. Pode ser reexecutado com segurança
-- (tipos, tabelas, policies e triggers são criados de forma idempotente).
-- =============================================================================

-- Fuso padrão da barbearia (afeta now()::date, exibição de timestamptz, etc.)
alter database postgres set timezone to 'America/Sao_Paulo';
set timezone to 'America/Sao_Paulo';

create extension if not exists pgcrypto with schema extensions;
create extension if not exists btree_gist with schema extensions;

-- -----------------------------------------------------------------------------
-- Tipos
-- -----------------------------------------------------------------------------
do $$ begin
  create type public.user_role as enum ('client', 'barber', 'admin');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.forma_pagamento as enum ('pix', 'dinheiro', 'cartao_credito', 'cartao_debito');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.status_pacote as enum ('ativo', 'expirado', 'concluido');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.tipo_movimentacao as enum ('consumo', 'estorno', 'migracao_inicial');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.status_agendamento as enum ('agendado', 'concluido', 'cancelado', 'nao_compareceu');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.tipo_agendamento as enum ('pacote', 'avulso');
exception when duplicate_object then null; end $$;

-- -----------------------------------------------------------------------------
-- Funções utilitárias sem dependência de tabelas
-- -----------------------------------------------------------------------------

-- Data de "hoje" no fuso da barbearia, independente do timezone da sessão.
create or replace function public.hoje_sp()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'America/Sao_Paulo')::date;
$$;

-- Mantém só dígitos e garante DDI 55 para números brasileiros (10 ou 11 dígitos).
-- Ex.: '(11) 98765-4321' -> '5511987654321'
create or replace function public.normalizar_telefone(p_telefone text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_digitos text;
begin
  if p_telefone is null then
    return null;
  end if;
  v_digitos := regexp_replace(p_telefone, '\D', '', 'g');
  if v_digitos = '' then
    return null;
  end if;
  if length(v_digitos) in (10, 11) then
    v_digitos := '55' || v_digitos;
  end if;
  return v_digitos;
end;
$$;

-- -----------------------------------------------------------------------------
-- Tabelas
-- -----------------------------------------------------------------------------
create table if not exists public.profiles (
  id             uuid primary key default gen_random_uuid(),
  auth_user_id   uuid unique references auth.users (id) on delete set null,
  nome_completo  text not null check (char_length(btrim(nome_completo)) between 2 and 120),
  telefone       text check (telefone ~ '^55[0-9]{10,11}$'),
  email          text check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role           public.user_role not null default 'client',
  invite_token   text unique check (char_length(invite_token) >= 16),
  ativo          boolean not null default true,
  created_at     timestamptz not null default now()
);
comment on column public.profiles.auth_user_id is 'Nulo enquanto o cliente pré-cadastrado (caderneta) não aceitar o convite.';
comment on column public.profiles.telefone is 'Somente dígitos com DDI 55 (normalizado por trigger).';
create index if not exists profiles_telefone_idx on public.profiles (telefone);
create index if not exists profiles_email_idx on public.profiles (lower(email));
create index if not exists profiles_role_idx on public.profiles (role) where ativo;

create table if not exists public.services (
  id                     uuid primary key default gen_random_uuid(),
  nome                   text not null unique check (char_length(btrim(nome)) between 2 and 80),
  duracao_minutos        integer not null default 60 check (duracao_minutos between 5 and 480),
  preco_avulso_centavos  integer not null default 0 check (preco_avulso_centavos >= 0),
  ativo                  boolean not null default true,
  created_at             timestamptz not null default now()
);

create table if not exists public.package_templates (
  id              uuid primary key default gen_random_uuid(),
  nome            text not null check (char_length(btrim(nome)) between 2 and 120),
  descricao       text,
  preco_centavos  integer not null check (preco_centavos >= 0),
  tem_validade    boolean not null default false,
  validade_dias   integer,
  ativo           boolean not null default true,
  created_at      timestamptz not null default now(),
  constraint package_templates_validade_ck check (
    (tem_validade and validade_dias is not null and validade_dias > 0)
    or (not tem_validade and validade_dias is null)
  )
);

create table if not exists public.package_template_items (
  id           uuid primary key default gen_random_uuid(),
  template_id  uuid not null references public.package_templates (id) on delete cascade,
  service_id   uuid not null references public.services (id) on delete restrict,
  quantidade   integer not null check (quantidade > 0),
  unique (template_id, service_id)
);
create index if not exists package_template_items_service_idx on public.package_template_items (service_id);

create table if not exists public.client_packages (
  id                    uuid primary key default gen_random_uuid(),
  client_id             uuid not null references public.profiles (id) on delete restrict,
  template_id           uuid references public.package_templates (id) on delete set null,
  nome_pacote_snapshot  text not null check (char_length(btrim(nome_pacote_snapshot)) >= 2),
  data_pagamento        date not null default public.hoje_sp(),
  data_vencimento       date,
  valor_pago_centavos   integer not null check (valor_pago_centavos >= 0),
  forma_pagamento       public.forma_pagamento not null,
  status                public.status_pacote not null default 'ativo',
  registrado_por        uuid references public.profiles (id) on delete set null,
  created_at            timestamptz not null default now(),
  constraint client_packages_vencimento_ck check (data_vencimento is null or data_vencimento >= data_pagamento)
);
comment on column public.client_packages.template_id is 'Nulo quando o pacote foi montado sob medida na venda.';
comment on column public.client_packages.data_vencimento is 'Nulo = sem trava de data (encerra quando os créditos acabarem).';
create index if not exists client_packages_client_idx on public.client_packages (client_id, status);
create index if not exists client_packages_template_idx on public.client_packages (template_id);

create table if not exists public.client_package_credits (
  id                    uuid primary key default gen_random_uuid(),
  client_package_id     uuid not null references public.client_packages (id) on delete cascade,
  service_id            uuid not null references public.services (id) on delete restrict,
  quantidade_total      integer not null check (quantidade_total > 0),
  quantidade_usada      integer not null default 0 check (quantidade_usada >= 0),
  quantidade_reservada  integer not null default 0 check (quantidade_reservada >= 0),
  unique (client_package_id, service_id),
  constraint client_package_credits_saldo_ck check (quantidade_usada + quantidade_reservada <= quantidade_total)
);
create index if not exists client_package_credits_service_idx on public.client_package_credits (service_id);

create table if not exists public.appointments (
  id                 uuid primary key default gen_random_uuid(),
  client_id          uuid not null references public.profiles (id) on delete restrict,
  barber_id          uuid not null references public.profiles (id) on delete restrict,
  service_id         uuid not null references public.services (id) on delete restrict,
  client_package_id  uuid references public.client_packages (id) on delete restrict,
  data_hora_inicio   timestamptz not null,
  data_hora_fim      timestamptz not null,
  status             public.status_agendamento not null default 'agendado',
  tipo               public.tipo_agendamento not null,
  observacao         text,
  created_at         timestamptz not null default now(),
  constraint appointments_periodo_ck check (data_hora_fim > data_hora_inicio),
  constraint appointments_tipo_pacote_ck check ((tipo = 'pacote') = (client_package_id is not null)),
  -- Um barbeiro não pode ter dois horários ATIVOS sobrepostos. '[)' permite 09:00-10:00 seguido de 10:00-11:00.
  constraint appointments_sem_sobreposicao exclude using gist (
    barber_id with =,
    tstzrange(data_hora_inicio, data_hora_fim, '[)') with &&
  ) where (status = 'agendado')
);
create index if not exists appointments_client_idx on public.appointments (client_id, data_hora_inicio desc);
create index if not exists appointments_barber_idx on public.appointments (barber_id, data_hora_inicio);
create index if not exists appointments_package_idx on public.appointments (client_package_id) where client_package_id is not null;

create table if not exists public.package_usage_logs (
  id                 uuid primary key default gen_random_uuid(),
  client_package_id  uuid not null references public.client_packages (id) on delete cascade,
  service_id         uuid not null references public.services (id) on delete restrict,
  barber_id          uuid references public.profiles (id) on delete set null,
  appointment_id     uuid references public.appointments (id) on delete set null,
  tipo_movimentacao  public.tipo_movimentacao not null,
  quantidade         integer not null default 1 check (quantidade > 0),
  data_hora          timestamptz not null default now(),
  observacao         text,
  registrado_por     uuid references public.profiles (id) on delete set null
);
comment on table public.package_usage_logs is 'Histórico imutável (append-only) de movimentações de créditos.';
create index if not exists package_usage_logs_package_idx on public.package_usage_logs (client_package_id, data_hora desc);

-- Idempotência da baixa rápida e vínculo do estorno (adicionados em 12/12/2026)
alter table public.package_usage_logs add column if not exists request_id uuid;
alter table public.package_usage_logs add column if not exists estorno_de uuid;
do $$ begin
  alter table public.package_usage_logs
    add constraint package_usage_logs_request_id_key unique (request_id);
exception when duplicate_object or duplicate_table then null; end $$;
do $$ begin
  alter table public.package_usage_logs
    add constraint package_usage_logs_estorno_de_key unique (estorno_de);
exception when duplicate_object or duplicate_table then null; end $$;
do $$ begin
  alter table public.package_usage_logs
    add constraint package_usage_logs_estorno_de_fkey
    foreign key (estorno_de) references public.package_usage_logs (id) on delete restrict;
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.package_usage_logs
    add constraint package_usage_logs_estorno_ck check (estorno_de is null or tipo_movimentacao = 'estorno');
exception when duplicate_object then null; end $$;
comment on column public.package_usage_logs.request_id is 'Chave de idempotência da baixa rápida (evita lançamento duplicado por clique duplo).';
comment on column public.package_usage_logs.estorno_de is 'Lançamento (consumo/migração) que este estorno desfaz.';

-- -----------------------------------------------------------------------------
-- Produtos, bebidas e caderneta de consumo mensal (17/12/2026)
-- -----------------------------------------------------------------------------
do $$ begin
  create type public.categoria_produto as enum ('produto', 'bebida');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.tipo_item_caderneta as enum ('servico', 'produto', 'bebida');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.status_caderneta as enum ('em_aberto', 'quitado');
exception when duplicate_object then null; end $$;

create table if not exists public.products (
  id              uuid primary key default gen_random_uuid(),
  nome            text not null check (char_length(btrim(nome)) between 2 and 80),
  categoria       public.categoria_produto not null,
  preco_centavos  integer not null check (preco_centavos between 0 and 10000000),
  ativo           boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create unique index if not exists products_nome_key on public.products (lower(nome));

create or replace function public.products_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.nome := btrim(regexp_replace(new.nome, '\s+', ' ', 'g'));
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists products_before_write on public.products;
create trigger products_before_write
  before insert or update on public.products
  for each row execute function public.products_before_write();

-- Venda de balcão (paga na hora): entra no caixa do dia em data_hora.
create table if not exists public.product_sales (
  id                    uuid primary key default gen_random_uuid(),
  client_id             uuid references public.profiles (id) on delete restrict,
  data_hora             timestamptz not null default now(),
  desconto_centavos     integer not null default 0 check (desconto_centavos >= 0),
  valor_total_centavos  integer not null check (valor_total_centavos > 0),
  forma_pagamento       public.forma_pagamento not null,
  registrado_por        uuid references public.profiles (id) on delete set null,
  request_id            uuid not null unique
);
comment on table public.product_sales is 'Vendas de produtos/bebidas pagas na hora. Escrita só pela RPC vender_produtos.';
comment on column public.product_sales.client_id is 'Nulo = venda de balcão sem cliente identificado.';
comment on column public.product_sales.valor_total_centavos is 'Valor recebido (soma dos itens menos o desconto). Entra no caixa.';
create index if not exists product_sales_data_idx on public.product_sales (data_hora);
create index if not exists product_sales_client_idx on public.product_sales (client_id) where client_id is not null;

create table if not exists public.product_sale_items (
  id                       uuid primary key default gen_random_uuid(),
  sale_id                  uuid not null references public.product_sales (id) on delete cascade,
  product_id               uuid not null references public.products (id) on delete restrict,
  descricao                text not null,
  categoria                public.categoria_produto not null,
  quantidade               integer not null check (quantidade between 1 and 99),
  preco_tabela_centavos    integer not null check (preco_tabela_centavos >= 0),
  valor_unitario_centavos  integer not null check (valor_unitario_centavos >= 0)
);
comment on column public.product_sale_items.descricao is 'Nome do produto no momento da venda (snapshot).';
create index if not exists product_sale_items_sale_idx on public.product_sale_items (sale_id);
create index if not exists product_sale_items_product_idx on public.product_sale_items (product_id);

-- Caderneta: o que o cliente consumiu para pagar depois. Nunca é entrada de caixa.
create table if not exists public.tab_entries (
  id                       uuid primary key default gen_random_uuid(),
  client_id                uuid not null references public.profiles (id) on delete restrict,
  tipo                     public.tipo_item_caderneta not null,
  service_id               uuid references public.services (id) on delete restrict,
  product_id               uuid references public.products (id) on delete restrict,
  appointment_id           uuid references public.appointments (id) on delete restrict,
  barber_id                uuid references public.profiles (id) on delete set null,
  descricao                text not null,
  quantidade               integer not null default 1 check (quantidade between 1 and 99),
  valor_unitario_centavos  integer not null check (valor_unitario_centavos > 0),
  valor_total_centavos     integer not null,
  valor_abatido_centavos   integer not null default 0,
  status                   public.status_caderneta not null default 'em_aberto',
  data_hora                timestamptz not null default now(),
  registrado_por           uuid references public.profiles (id) on delete set null,
  request_id               uuid,
  created_at               timestamptz not null default now(),
  constraint tab_entries_item_ck check (
    (tipo = 'servico' and service_id is not null and product_id is null)
    or (tipo <> 'servico' and product_id is not null and service_id is null)
  ),
  constraint tab_entries_total_ck check (valor_total_centavos = quantidade * valor_unitario_centavos),
  constraint tab_entries_abatido_ck check (valor_abatido_centavos between 0 and valor_total_centavos),
  constraint tab_entries_status_ck check ((status = 'quitado') = (valor_abatido_centavos = valor_total_centavos))
);
comment on table public.tab_entries is 'Caderneta (conta mensal): itens consumidos para pagar depois. Escrita só por RPC.';
comment on column public.tab_entries.valor_abatido_centavos is
  'Quanto já foi coberto por pagamentos/descontos (do item mais antigo para o mais novo). Saldo = total - abatido.';
comment on column public.tab_entries.barber_id is 'Quem atendeu. Serviço sem agendamento só conta na cadeira quando informado.';
create index if not exists tab_entries_client_idx on public.tab_entries (client_id, status, data_hora);
create index if not exists tab_entries_data_idx on public.tab_entries (data_hora);
create index if not exists tab_entries_product_idx on public.tab_entries (product_id) where product_id is not null;
create index if not exists tab_entries_request_idx on public.tab_entries (request_id) where request_id is not null;
-- O serviço de um agendamento só pode ser lançado uma vez (produtos do mesmo atendimento podem ser vários)
create unique index if not exists tab_entries_servico_agendamento_key
  on public.tab_entries (appointment_id) where tipo = 'servico' and appointment_id is not null;

-- Recebimentos da caderneta: entram no caixa em data_pagamento.
create table if not exists public.tab_payments (
  id                   uuid primary key default gen_random_uuid(),
  client_id            uuid not null references public.profiles (id) on delete restrict,
  valor_pago_centavos  integer not null check (valor_pago_centavos > 0),
  desconto_centavos    integer not null default 0 check (desconto_centavos >= 0),
  forma_pagamento      public.forma_pagamento not null,
  data_pagamento       date not null default public.hoje_sp(),
  recebido_por         uuid references public.profiles (id) on delete set null,
  request_id           uuid not null unique,
  created_at           timestamptz not null default now()
);
comment on table public.tab_payments is 'Pagamentos (totais ou parciais) da caderneta. Escrita só pela RPC receber_caderneta.';
create index if not exists tab_payments_data_idx on public.tab_payments (data_pagamento);
create index if not exists tab_payments_client_idx on public.tab_payments (client_id, data_pagamento desc);

-- -----------------------------------------------------------------------------
-- Helpers de autorização (security definer: leem profiles sem recursão de RLS)
-- -----------------------------------------------------------------------------
create or replace function public.app_profile_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id
  from public.profiles p
  where p.auth_user_id = (select auth.uid()) and p.ativo
$$;

create or replace function public.app_role()
returns public.user_role
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
  from public.profiles p
  where p.auth_user_id = (select auth.uid()) and p.ativo
$$;

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.app_role() in ('barber', 'admin'), false)
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.app_role() = 'admin', false)
$$;

-- -----------------------------------------------------------------------------
-- Triggers de profiles
-- -----------------------------------------------------------------------------

-- Normaliza telefone/e-mail e gera invite_token para clientes pré-cadastrados.
create or replace function public.profiles_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.nome_completo := btrim(regexp_replace(new.nome_completo, '\s+', ' ', 'g'));
  new.telefone := public.normalizar_telefone(new.telefone);
  new.email := nullif(lower(btrim(new.email)), '');

  if tg_op = 'INSERT' and new.auth_user_id is null and new.role = 'client' and new.invite_token is null then
    new.invite_token := encode(extensions.gen_random_bytes(16), 'hex');
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_before_write on public.profiles;
create trigger profiles_before_write
  before insert or update on public.profiles
  for each row execute function public.profiles_before_write();

-- Impede escalonamento de privilégio por escrita direta via API.
-- Funções security definer (owner = postgres) e a service_role não passam por aqui.
create or replace function public.profiles_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('authenticated', 'anon') or public.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.role <> 'client' or new.auth_user_id is not null then
      raise exception 'Somente administradores podem cadastrar equipe ou vincular contas.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if new.role is distinct from old.role then
    raise exception 'Somente administradores podem alterar o perfil de acesso.' using errcode = '42501';
  end if;
  if new.auth_user_id is distinct from old.auth_user_id then
    raise exception 'O vínculo de conta só pode ser feito pelo convite.' using errcode = '42501';
  end if;
  if not public.is_staff()
     and (new.invite_token is distinct from old.invite_token or new.ativo is distinct from old.ativo) then
    raise exception 'Operação não permitida.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard
  before insert or update on public.profiles
  for each row execute function public.profiles_guard();

-- Cria (ou vincula via convite) o profile de um usuário do Auth. Idempotente.
-- O role é SEMPRE 'client': metadados do usuário nunca definem permissão.
create or replace function public.criar_profile_cliente(
  p_user_id  uuid,
  p_email    text,
  p_meta     jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token     text := nullif(btrim(p_meta ->> 'invite_token'), '');
  v_nome      text := nullif(btrim(p_meta ->> 'nome_completo'), '');
  v_telefone  text := public.normalizar_telefone(p_meta ->> 'telefone');
  v_email     text := nullif(lower(btrim(p_email)), '');
  v_profile   uuid;
begin
  select id into v_profile from public.profiles where auth_user_id = p_user_id;
  if v_profile is not null then
    return v_profile;
  end if;

  if v_telefone !~ '^55[0-9]{10,11}$' then
    v_telefone := null;
  end if;
  -- Dados fora do padrão viram nulo em vez de impedir a criação do perfil
  if v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    v_email := null;
  end if;

  if v_token is not null then
    update public.profiles
       set auth_user_id = p_user_id,
           invite_token = null,
           email = coalesce(v_email, email),
           telefone = coalesce(telefone, v_telefone)
     where invite_token = v_token
       and auth_user_id is null
       and role = 'client'
       and ativo
    returning id into v_profile;

    if v_profile is not null then
      return v_profile;
    end if;
  end if;

  if v_nome is null or char_length(v_nome) < 2 then
    v_nome := nullif(split_part(coalesce(v_email, ''), '@', 1), '');
    if v_nome is null or char_length(v_nome) < 2 then
      v_nome := 'Cliente';
    end if;
  end if;

  insert into public.profiles (auth_user_id, nome_completo, telefone, email, role, ativo)
  values (p_user_id, left(v_nome, 120), v_telefone, v_email, 'client', true)
  on conflict (auth_user_id) do nothing
  returning id into v_profile;

  if v_profile is null then
    select id into v_profile from public.profiles where auth_user_id = p_user_id;
  end if;

  return v_profile;
end;
$$;

-- Trigger do Auth: nunca derruba o cadastro. Se falhar, registra um WARNING
-- (visível em Logs > Postgres) e o app recria o perfil no primeiro login.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform public.criar_profile_cliente(new.id, new.email, new.raw_user_meta_data);
  exception when others then
    raise warning 'handle_new_user: falha ao criar profile de % (%): %', new.id, sqlstate, sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Retorna o profile ATIVO do usuário logado, criando-o se não existir.
-- Retorna null se o profile existir mas estiver inativo (bloqueado pela barbearia).
create or replace function public.garantir_meu_perfil()
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := auth.uid();
  v_user     record;
  v_profile  public.profiles%rowtype;
begin
  if v_uid is null then
    raise exception 'É preciso estar logado.' using errcode = '42501';
  end if;

  select * into v_profile from public.profiles where auth_user_id = v_uid;

  if not found then
    select u.email, u.raw_user_meta_data into v_user from auth.users u where u.id = v_uid;
    if not found then
      raise exception 'Usuário não encontrado.' using errcode = 'P0002';
    end if;
    perform public.criar_profile_cliente(v_uid, v_user.email, v_user.raw_user_meta_data);
    select * into v_profile from public.profiles where auth_user_id = v_uid;
  end if;

  if not v_profile.ativo then
    return null;
  end if;
  return v_profile;
end;
$$;

-- -----------------------------------------------------------------------------
-- Convites (clientes migrados das cadernetas)
-- -----------------------------------------------------------------------------

-- Consulta pública e mínima: só o primeiro nome, para a tela de boas-vindas.
create or replace function public.consultar_convite(p_token text)
returns table (primeiro_nome text)
language sql
stable
security definer
set search_path = ''
as $$
  select split_part(p.nome_completo, ' ', 1)
  from public.profiles p
  where p.invite_token = p_token
    and p.auth_user_id is null
    and p.role = 'client'
    and p.ativo
    and char_length(p_token) >= 16
$$;

-- Para quem já está logado: vincula a conta atual ao perfil pré-cadastrado.
-- Se a conta já tinha um profile "vazio" (sem pacotes/agendamentos), ele é descartado.
create or replace function public.aceitar_convite(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := auth.uid();
  v_email     text;
  v_convite   uuid;
  v_atual     public.profiles%rowtype;
begin
  if v_uid is null then
    raise exception 'É preciso estar logado para aceitar o convite.' using errcode = '42501';
  end if;

  select id into v_convite
  from public.profiles
  where invite_token = p_token and auth_user_id is null and role = 'client' and ativo
  for update;

  if v_convite is null then
    raise exception 'Convite inválido ou já utilizado.' using errcode = 'P0002';
  end if;

  select * into v_atual from public.profiles where auth_user_id = v_uid for update;

  if found then
    if v_atual.role <> 'client'
       or exists (select 1 from public.client_packages where client_id = v_atual.id)
       or exists (select 1 from public.appointments where client_id = v_atual.id)
       or exists (select 1 from public.tab_entries where client_id = v_atual.id)
       or exists (select 1 from public.tab_payments where client_id = v_atual.id)
       or exists (select 1 from public.product_sales where client_id = v_atual.id) then
      raise exception 'Sua conta já possui histórico. Peça à barbearia para unificar os cadastros.'
        using errcode = 'P0001';
    end if;
    delete from public.profiles where id = v_atual.id;
  end if;

  select email into v_email from auth.users where id = v_uid;

  update public.profiles
     set auth_user_id = v_uid,
         invite_token = null,
         email = coalesce(v_email, email),
         telefone = coalesce(telefone, v_atual.telefone)
   where id = v_convite;

  return v_convite;
end;
$$;

-- listar_barbeiros(): ver seção Agenda (depende de barber_hours).

-- -----------------------------------------------------------------------------
-- Venda de pacotes (snapshot)
-- -----------------------------------------------------------------------------
-- Copia nome e créditos no momento da venda. Mudanças futuras no modelo não
-- afetam o pacote vendido. Pacotes anteriores do cliente NÃO são alterados.
--   * Por modelo: p_template_id (p_itens/p_nome_pacote opcionais sobrescrevem).
--   * Sob medida: p_template_id nulo + p_nome_pacote + p_itens
--     (p_itens = '[{"service_id": "...", "quantidade": 2}, ...]').
--   * Validade, em ordem de prioridade:
--       p_sem_validade = true  -> sem trava de data
--       p_data_vencimento      -> data explícita (ajuste na hora da venda)
--       p_validade_dias        -> data_pagamento + dias
--       senão                  -> regra do modelo (ou sem prazo, se sob medida)
--   * Migração da caderneta: p_usados = '[{"service_id": "...", "quantidade": 1}]'
--     marca créditos já usados no papel e grava um log 'migracao_inicial' por serviço.
drop function if exists public.vender_pacote(uuid, integer, public.forma_pagamento, uuid, text, jsonb, integer, date);

create or replace function public.vender_pacote(
  p_client_id            uuid,
  p_valor_pago_centavos  integer,
  p_forma_pagamento      public.forma_pagamento,
  p_template_id          uuid default null,
  p_nome_pacote          text default null,
  p_itens                jsonb default null,
  p_validade_dias        integer default null,
  p_data_pagamento       date default null,
  p_data_vencimento      date default null,
  p_sem_validade         boolean default false,
  p_usados               jsonb default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_template      public.package_templates%rowtype;
  v_nome          text;
  v_data_pgto     date := coalesce(p_data_pagamento, public.hoje_sp());
  v_vencimento    date;
  v_pacote        uuid;
  v_qtd_itens     integer;
  v_usado         record;
  v_credito       public.client_package_credits%rowtype;
  v_eu            uuid := public.app_profile_id();
begin
  if not public.is_staff() then
    raise exception 'Apenas a equipe pode vender pacotes.' using errcode = '42501';
  end if;

  if not exists (select 1 from public.profiles where id = p_client_id and role = 'client' and ativo) then
    raise exception 'Cliente não encontrado ou inativo.' using errcode = 'P0002';
  end if;

  if p_valor_pago_centavos is null or p_valor_pago_centavos < 0 then
    raise exception 'Valor pago inválido.' using errcode = '22023';
  end if;

  if v_data_pgto > public.hoje_sp() then
    raise exception 'A data do pagamento não pode ser no futuro.' using errcode = '22023';
  end if;

  if p_validade_dias is not null and p_validade_dias <= 0 then
    raise exception 'A validade deve ser maior que zero.' using errcode = '22023';
  end if;

  if p_template_id is not null then
    select * into v_template from public.package_templates where id = p_template_id;
    if not found then
      raise exception 'Modelo de pacote não encontrado.' using errcode = 'P0002';
    end if;
    v_nome := coalesce(nullif(btrim(p_nome_pacote), ''), v_template.nome);
  else
    v_nome := nullif(btrim(p_nome_pacote), '');
    if v_nome is null or char_length(v_nome) < 2 then
      raise exception 'Informe o nome do pacote personalizado.' using errcode = '22023';
    end if;
    if p_itens is null then
      raise exception 'Informe os serviços do pacote personalizado.' using errcode = '22023';
    end if;
  end if;

  v_vencimento := case
    when coalesce(p_sem_validade, false) then null
    when p_data_vencimento is not null then p_data_vencimento
    when p_validade_dias is not null then v_data_pgto + p_validade_dias
    when p_template_id is not null and v_template.tem_validade then v_data_pgto + v_template.validade_dias
    else null
  end;

  if v_vencimento is not null and v_vencimento < v_data_pgto then
    raise exception 'O vencimento não pode ser anterior ao pagamento.' using errcode = '22023';
  end if;

  insert into public.client_packages (
    client_id, template_id, nome_pacote_snapshot, data_pagamento, data_vencimento,
    valor_pago_centavos, forma_pagamento, status, registrado_por
  ) values (
    p_client_id, p_template_id, left(v_nome, 120), v_data_pgto, v_vencimento,
    p_valor_pago_centavos, p_forma_pagamento,
    case when v_vencimento is not null and v_vencimento < public.hoje_sp()
         then 'expirado'::public.status_pacote else 'ativo'::public.status_pacote end,
    v_eu
  )
  returning id into v_pacote;

  if p_itens is not null then
    if jsonb_typeof(p_itens) <> 'array' then
      raise exception 'Lista de serviços inválida.' using errcode = '22023';
    end if;
    insert into public.client_package_credits (client_package_id, service_id, quantidade_total)
    select v_pacote, i.service_id, sum(i.quantidade)
    from jsonb_to_recordset(p_itens) as i (service_id uuid, quantidade integer)
    join public.services s on s.id = i.service_id and s.ativo
    where i.quantidade > 0
    group by i.service_id;
  else
    insert into public.client_package_credits (client_package_id, service_id, quantidade_total)
    select v_pacote, it.service_id, it.quantidade
    from public.package_template_items it
    join public.services s on s.id = it.service_id and s.ativo
    where it.template_id = p_template_id;
  end if;

  get diagnostics v_qtd_itens = row_count;
  if v_qtd_itens = 0 then
    raise exception 'O pacote precisa ter ao menos um serviço ativo.' using errcode = '22023';
  end if;
  if p_itens is not null and v_qtd_itens <> (
    select count(distinct i.service_id)
    from jsonb_to_recordset(p_itens) as i (service_id uuid, quantidade integer)
  ) then
    raise exception 'Há serviços inválidos, inativos ou com quantidade zero no pacote.' using errcode = '22023';
  end if;

  -- Saldo já usado na caderneta
  if p_usados is not null then
    if jsonb_typeof(p_usados) <> 'array' then
      raise exception 'Lista de serviços já utilizados inválida.' using errcode = '22023';
    end if;

    for v_usado in
      select u.service_id, sum(u.quantidade)::integer as quantidade
      from jsonb_to_recordset(p_usados) as u (service_id uuid, quantidade integer)
      where coalesce(u.quantidade, 0) > 0
      group by u.service_id
    loop
      select * into v_credito
      from public.client_package_credits
      where client_package_id = v_pacote and service_id = v_usado.service_id;

      if not found then
        raise exception 'Um dos serviços já utilizados não faz parte do pacote.' using errcode = '22023';
      end if;
      if v_usado.quantidade > v_credito.quantidade_total then
        raise exception 'Quantidade já utilizada maior que a contratada para um dos serviços.' using errcode = '22023';
      end if;

      update public.client_package_credits
         set quantidade_usada = v_usado.quantidade
       where id = v_credito.id;

      insert into public.package_usage_logs (
        client_package_id, service_id, tipo_movimentacao, quantidade, data_hora, observacao, registrado_por
      ) values (
        v_pacote, v_usado.service_id, 'migracao_inicial', v_usado.quantidade,
        -- data do pagamento ao meio-dia (horário de SP): ordena o histórico antes dos atendimentos no app
        (v_data_pgto + time '12:00') at time zone 'America/Sao_Paulo',
        'Saldo já utilizado na caderneta: ' || v_usado.quantidade || ' de ' || v_credito.quantidade_total || '.',
        v_eu
      );
    end loop;
  end if;

  -- Horários futuros marcados como avulso (sem crédito na época) passam a usar o pacote novo
  perform public.vincular_agendamentos_ao_pacote(v_pacote);

  return v_pacote;
end;
$$;

-- -----------------------------------------------------------------------------
-- Modelos de pacote: cria/edita o modelo e substitui os itens numa só transação
-- p_itens = '[{"service_id": "...", "quantidade": 2}, ...]'; p_validade_dias nulo = sem prazo.
-- -----------------------------------------------------------------------------
create or replace function public.salvar_modelo_pacote(
  p_id              uuid,
  p_nome            text,
  p_descricao       text,
  p_preco_centavos  integer,
  p_validade_dias   integer,
  p_itens           jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id    uuid;
  v_nome  text := btrim(regexp_replace(coalesce(p_nome, ''), '\s+', ' ', 'g'));
begin
  if not public.is_staff() then
    raise exception 'Apenas a equipe pode gerenciar modelos de pacote.' using errcode = '42501';
  end if;
  if char_length(v_nome) not between 2 and 120 then
    raise exception 'Informe o nome do pacote (2 a 120 caracteres).' using errcode = '22023';
  end if;
  if p_preco_centavos is null or p_preco_centavos < 0 then
    raise exception 'Preço inválido.' using errcode = '22023';
  end if;
  if p_validade_dias is not null and p_validade_dias <= 0 then
    raise exception 'A validade deve ser maior que zero.' using errcode = '22023';
  end if;
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'Adicione ao menos um serviço ao pacote.' using errcode = '22023';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_itens) as i (service_id uuid, quantidade integer)
    left join public.services s on s.id = i.service_id and s.ativo
    where i.quantidade is null or i.quantidade <= 0 or s.id is null
  ) then
    raise exception 'Há serviços inválidos, inativos ou com quantidade zero no pacote.' using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.package_templates (nome, descricao, preco_centavos, tem_validade, validade_dias)
    values (v_nome, nullif(btrim(p_descricao), ''), p_preco_centavos, p_validade_dias is not null, p_validade_dias)
    returning id into v_id;
  else
    update public.package_templates
       set nome = v_nome,
           descricao = nullif(btrim(p_descricao), ''),
           preco_centavos = p_preco_centavos,
           tem_validade = p_validade_dias is not null,
           validade_dias = p_validade_dias
     where id = p_id
    returning id into v_id;
    if v_id is null then
      raise exception 'Modelo de pacote não encontrado.' using errcode = 'P0002';
    end if;
    -- Itens de modelo não são referenciados por pacotes vendidos (snapshot): pode substituir.
    delete from public.package_template_items where template_id = v_id;
  end if;

  insert into public.package_template_items (template_id, service_id, quantidade)
  select v_id, i.service_id, sum(i.quantidade)
  from jsonb_to_recordset(p_itens) as i (service_id uuid, quantidade integer)
  group by i.service_id;

  return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Baixa rápida: atendimento sem agendamento, consome 1 crédito na hora.
-- p_request_id é gerado pelo app a cada toque: repetir a chamada com o mesmo id
-- (clique duplo, reenvio por rede ruim) devolve o mesmo lançamento sem consumir de novo.
-- -----------------------------------------------------------------------------
create or replace function public.registrar_atendimento(
  p_client_package_id  uuid,
  p_service_id         uuid,
  p_request_id         uuid,
  p_observacao         text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pacote   public.client_packages%rowtype;
  v_credito  public.client_package_credits%rowtype;
  v_log      uuid;
  v_eu       uuid := public.app_profile_id();
begin
  if not public.is_staff() then
    raise exception 'Apenas a equipe pode registrar atendimentos.' using errcode = '42501';
  end if;
  if p_request_id is null then
    raise exception 'Requisição inválida.' using errcode = '22023';
  end if;

  -- Trava o pacote: serializa baixas/estornos concorrentes do mesmo pacote
  select * into v_pacote from public.client_packages where id = p_client_package_id for update;
  if not found then
    raise exception 'Pacote não encontrado.' using errcode = 'P0002';
  end if;

  select id into v_log from public.package_usage_logs where request_id = p_request_id;
  if v_log is not null then
    return v_log;
  end if;

  if v_pacote.status <> 'ativo' then
    raise exception 'Este pacote está %.', v_pacote.status using errcode = 'P0001';
  end if;
  if v_pacote.data_vencimento is not null and v_pacote.data_vencimento < public.hoje_sp() then
    raise exception 'Este pacote venceu em %.', to_char(v_pacote.data_vencimento, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;

  select * into v_credito
  from public.client_package_credits
  where client_package_id = p_client_package_id and service_id = p_service_id
  for update;
  if not found then
    raise exception 'Este pacote não inclui esse serviço.' using errcode = 'P0001';
  end if;
  if v_credito.quantidade_total - v_credito.quantidade_usada - v_credito.quantidade_reservada <= 0 then
    if v_credito.quantidade_reservada > 0 then
      raise exception 'Os créditos restantes deste serviço estão reservados para agendamentos.' using errcode = 'P0001';
    end if;
    raise exception 'Sem saldo disponível para este serviço.' using errcode = 'P0001';
  end if;

  update public.client_package_credits
     set quantidade_usada = quantidade_usada + 1
   where id = v_credito.id;

  insert into public.package_usage_logs (
    client_package_id, service_id, barber_id, tipo_movimentacao, quantidade,
    observacao, registrado_por, request_id
  ) values (
    p_client_package_id, p_service_id, v_eu, 'consumo', 1,
    nullif(btrim(p_observacao), ''), v_eu, p_request_id
  )
  returning id into v_log;

  return v_log;
end;
$$;

-- -----------------------------------------------------------------------------
-- Estorno: devolve o crédito de um consumo (ou de uma migração da caderneta).
-- O lançamento original permanece; grava-se um novo log 'estorno' com o motivo.
-- -----------------------------------------------------------------------------
create or replace function public.estornar_lancamento(p_log_id uuid, p_motivo text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_original  public.package_usage_logs%rowtype;
  v_motivo    text := btrim(coalesce(p_motivo, ''));
  v_log       uuid;
  v_linhas    integer;
begin
  if not public.is_staff() then
    raise exception 'Apenas a equipe pode estornar atendimentos.' using errcode = '42501';
  end if;
  if char_length(v_motivo) < 3 then
    raise exception 'Informe o motivo do estorno.' using errcode = '22023';
  end if;

  select * into v_original from public.package_usage_logs where id = p_log_id;
  if not found then
    raise exception 'Lançamento não encontrado.' using errcode = 'P0002';
  end if;
  if v_original.tipo_movimentacao not in ('consumo', 'migracao_inicial') then
    raise exception 'Só é possível estornar atendimentos realizados.' using errcode = 'P0001';
  end if;

  perform 1 from public.client_packages where id = v_original.client_package_id for update;

  if exists (select 1 from public.package_usage_logs where estorno_de = p_log_id) then
    raise exception 'Este lançamento já foi estornado.' using errcode = 'P0001';
  end if;

  update public.client_package_credits
     set quantidade_usada = quantidade_usada - v_original.quantidade
   where client_package_id = v_original.client_package_id
     and service_id = v_original.service_id
     and quantidade_usada >= v_original.quantidade;
  get diagnostics v_linhas = row_count;
  if v_linhas = 0 then
    raise exception 'Saldo do pacote inconsistente: não há créditos usados para estornar.' using errcode = 'P0001';
  end if;

  insert into public.package_usage_logs (
    client_package_id, service_id, barber_id, appointment_id, tipo_movimentacao,
    quantidade, observacao, registrado_por, estorno_de
  ) values (
    v_original.client_package_id, v_original.service_id, v_original.barber_id, v_original.appointment_id,
    'estorno', v_original.quantidade, left(v_motivo, 300), public.app_profile_id(), p_log_id
  )
  returning id into v_log;

  return v_log;
end;
$$;

-- -----------------------------------------------------------------------------
-- Histórico de serviços do cliente (lançamentos de pacote + avulsos concluídos + serviços lançados
-- direto na caderneta, sem agendamento).
-- O próprio cliente ou a equipe. Expõe o nome do barbeiro sem abrir profiles ao cliente;
-- observações internas (ex.: motivo do estorno) só para a equipe.
-- -----------------------------------------------------------------------------
create or replace function public.historico_servicos(p_client_id uuid, p_limite integer default 100)
returns table (
  id                 uuid,
  tipo               text,
  data_hora          timestamptz,
  servico            text,
  barbeiro           text,
  quantidade         integer,
  pacote             text,
  client_package_id  uuid,
  observacao         text,
  estornado          boolean,
  estorno_de         uuid
)
language sql
stable
security definer
set search_path = ''
as $$
  with acesso as (
    select (p_client_id = public.app_profile_id()) as dono, public.is_staff() as equipe
  )
  select * from (
    select l.id, l.tipo_movimentacao::text, l.data_hora, s.nome, b.nome_completo, l.quantidade,
           cp.nome_pacote_snapshot, cp.id,
           case when a.equipe then l.observacao end,
           exists (select 1 from public.package_usage_logs e where e.estorno_de = l.id),
           l.estorno_de
    from public.package_usage_logs l
    join public.client_packages cp on cp.id = l.client_package_id
    join public.services s on s.id = l.service_id
    left join public.profiles b on b.id = l.barber_id
    cross join acesso a
    where cp.client_id = p_client_id and (a.dono or a.equipe)

    union all

    select ap.id, 'avulso', ap.data_hora_inicio, s.nome, b.nome_completo, 1,
           null, null,
           case when a.equipe then ap.observacao end,
           false, null
    from public.appointments ap
    join public.services s on s.id = ap.service_id
    left join public.profiles b on b.id = ap.barber_id
    cross join acesso a
    where ap.client_id = p_client_id and ap.tipo = 'avulso' and ap.status = 'concluido'
      and (a.dono or a.equipe)

    union all

    select t.id, 'avulso', t.data_hora, t.descricao, b.nome_completo, t.quantidade,
           null, null, null, false, null
    from public.tab_entries t
    left join public.profiles b on b.id = t.barber_id
    cross join acesso a
    where t.client_id = p_client_id and t.tipo = 'servico' and t.appointment_id is null
      and (a.dono or a.equipe)
  ) h
  order by h.data_hora desc
  limit least(greatest(coalesce(p_limite, 100), 1), 500)
$$;

-- Marca como expirados os pacotes vencidos. Agendar diariamente via pg_cron:
--   select cron.schedule('expirar-pacotes', '5 3 * * *', 'select public.expirar_pacotes_vencidos()');
create or replace function public.expirar_pacotes_vencidos()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total integer;
begin
  update public.client_packages
     set status = 'expirado'
   where status = 'ativo'
     and data_vencimento is not null
     and data_vencimento < public.hoje_sp();
  get diagnostics v_total = row_count;
  return v_total;
end;
$$;

-- Encerra o pacote automaticamente quando todos os créditos foram consumidos
-- (e reabre se um estorno devolver saldo).
create or replace function public.sincronizar_status_pacote()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_esgotado boolean;
begin
  select not exists (
    select 1 from public.client_package_credits c
    where c.client_package_id = new.client_package_id
      and c.quantidade_usada < c.quantidade_total
  ) into v_esgotado;

  update public.client_packages p
     set status = case
       when v_esgotado then 'concluido'::public.status_pacote
       when p.data_vencimento is not null and p.data_vencimento < public.hoje_sp() then 'expirado'::public.status_pacote
       else 'ativo'::public.status_pacote
     end
   where p.id = new.client_package_id
     and p.status in ('ativo', 'concluido')
     and p.status is distinct from (case when v_esgotado then 'concluido' else 'ativo' end)::public.status_pacote;

  return null;
end;
$$;

drop trigger if exists client_package_credits_status on public.client_package_credits;
create trigger client_package_credits_status
  after insert or update of quantidade_usada, quantidade_total on public.client_package_credits
  for each row execute function public.sincronizar_status_pacote();

-- -----------------------------------------------------------------------------
-- Agendamentos: integridade e movimentação de créditos
-- -----------------------------------------------------------------------------
create or replace function public.appointments_validar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pacote           public.client_packages%rowtype;
  v_checar_barbeiro  boolean;
  v_vinculando       boolean := false;
begin
  if tg_op = 'UPDATE' then
    if old.status <> 'agendado' and (
         new.status is distinct from old.status
      or new.data_hora_inicio is distinct from old.data_hora_inicio
      or new.data_hora_fim is distinct from old.data_hora_fim
      or new.barber_id is distinct from old.barber_id) then
      raise exception 'Agendamento já finalizado não pode ser alterado.' using errcode = 'P0001';
    end if;

    v_vinculando := old.status = 'agendado' and new.status = 'agendado'
      and old.tipo = 'avulso' and old.client_package_id is null
      and new.tipo = 'pacote' and new.client_package_id is not null;

    if new.client_id is distinct from old.client_id
       or new.service_id is distinct from old.service_id
       or (not v_vinculando and (new.client_package_id is distinct from old.client_package_id
                                 or new.tipo is distinct from old.tipo)) then
      raise exception 'Para trocar cliente, serviço ou pacote, cancele e crie um novo agendamento.' using errcode = 'P0001';
    end if;
  else
    if new.status <> 'agendado' then
      raise exception 'Novos agendamentos devem começar com status "agendado".' using errcode = 'P0001';
    end if;
    if not exists (select 1 from public.services where id = new.service_id and ativo) then
      raise exception 'Serviço inativo ou inexistente.' using errcode = 'P0002';
    end if;
    if not exists (select 1 from public.profiles where id = new.client_id and ativo) then
      raise exception 'Cliente inativo ou inexistente.' using errcode = 'P0002';
    end if;
  end if;

  if tg_op = 'INSERT' then
    v_checar_barbeiro := true;
  else
    v_checar_barbeiro := new.barber_id is distinct from old.barber_id;
  end if;

  if v_checar_barbeiro
     and not exists (
       select 1 from public.profiles
       where id = new.barber_id and role in ('barber', 'admin') and ativo
     ) then
    raise exception 'Barbeiro inválido.' using errcode = 'P0002';
  end if;

  if (tg_op = 'INSERT' and new.tipo = 'pacote') or v_vinculando then
    select * into v_pacote from public.client_packages where id = new.client_package_id;
    if not found or v_pacote.client_id <> new.client_id then
      raise exception 'O pacote informado não pertence a este cliente.' using errcode = '42501';
    end if;
    if v_pacote.status <> 'ativo' then
      raise exception 'Este pacote não está ativo.' using errcode = 'P0001';
    end if;
  end if;

  -- Avulso guarda o preço de tabela do dia e o valor combinado (receita não muda se o preço do
  -- serviço mudar depois). Valor cobrado e forma de pagamento só nascem na conclusão.
  if tg_op = 'INSERT' then
    if new.tipo = 'avulso' then
      select s.preco_avulso_centavos into new.preco_tabela_centavos from public.services s where s.id = new.service_id;
      new.valor_centavos := coalesce(new.valor_centavos, new.preco_tabela_centavos);
    else
      new.valor_centavos := null;
      new.preco_tabela_centavos := null;
    end if;
    new.valor_cobrado_centavos := null;
    new.forma_pagamento := null;
  elsif v_vinculando then
    -- deixou de ser avulso: não entra na receita de avulsos
    new.valor_centavos := null;
    new.preco_tabela_centavos := null;
  end if;

  if new.tipo = 'pacote' and new.status = 'agendado' then
    select * into v_pacote from public.client_packages where id = new.client_package_id;
    if v_pacote.data_vencimento is not null
       and (new.data_hora_inicio at time zone 'America/Sao_Paulo')::date > v_pacote.data_vencimento then
      raise exception 'O pacote vence em % — escolha uma data até o vencimento.',
        to_char(v_pacote.data_vencimento, 'DD/MM/YYYY') using errcode = 'P0001';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists appointments_validar on public.appointments;
create trigger appointments_validar
  before insert or update on public.appointments
  for each row execute function public.appointments_validar();

-- Reserva ao agendar (ou ao vincular um avulso ao pacote), consome ao concluir, libera ao cancelar/faltar.
create or replace function public.appointments_movimentar_creditos()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_credito   public.client_package_credits%rowtype;
  v_reservar  boolean;
begin
  if new.tipo <> 'pacote' then
    return null;
  end if;

  if tg_op = 'INSERT' then
    v_reservar := true;
  else
    -- avulso vinculado a um pacote (vincular_agendamentos_ao_pacote)
    v_reservar := old.client_package_id is null and new.status = 'agendado';
  end if;

  select * into v_credito
  from public.client_package_credits
  where client_package_id = new.client_package_id and service_id = new.service_id
  for update;

  if v_reservar then
    if not found then
      raise exception 'Este pacote não inclui o serviço escolhido.' using errcode = 'P0001';
    end if;
    if v_credito.quantidade_total - v_credito.quantidade_usada - v_credito.quantidade_reservada <= 0 then
      raise exception 'Sem créditos disponíveis para este serviço no pacote.' using errcode = 'P0001';
    end if;
    update public.client_package_credits
       set quantidade_reservada = quantidade_reservada + 1
     where id = v_credito.id;
    return null;
  end if;

  -- UPDATE: só interessa a saída do estado 'agendado'
  if old.status = 'agendado' and new.status <> 'agendado' then
    if new.status = 'concluido' then
      update public.client_package_credits
         set quantidade_reservada = quantidade_reservada - 1,
             quantidade_usada = quantidade_usada + 1
       where id = v_credito.id;

      insert into public.package_usage_logs (
        client_package_id, service_id, barber_id, appointment_id,
        tipo_movimentacao, quantidade, observacao, registrado_por
      ) values (
        new.client_package_id, new.service_id, new.barber_id, new.id,
        'consumo', 1, null, public.app_profile_id()
      );
    else
      -- cancelado / nao_compareceu: devolve a reserva
      update public.client_package_credits
         set quantidade_reservada = quantidade_reservada - 1
       where id = v_credito.id;
    end if;
  end if;

  return null;
end;
$$;

drop trigger if exists appointments_movimentar_creditos on public.appointments;
create trigger appointments_movimentar_creditos
  after insert or update of status, client_package_id on public.appointments
  for each row execute function public.appointments_movimentar_creditos();

-- Vincula ao pacote os agendamentos futuros AVULSOS do cliente, do mais próximo ao mais distante,
-- enquanto houver saldo do serviço e a data estiver na validade. Reserva via trigger. Uso interno.
create or replace function public.vincular_agendamentos_ao_pacote(p_client_package_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pacote  public.client_packages%rowtype;
  v_ag      record;
  v_total   integer := 0;
begin
  select * into v_pacote from public.client_packages where id = p_client_package_id for update;
  if not found or v_pacote.status <> 'ativo' then
    return 0;
  end if;

  for v_ag in
    select a.id, a.service_id
    from public.appointments a
    where a.client_id = v_pacote.client_id
      and a.status = 'agendado'
      and a.client_package_id is null
      and a.data_hora_inicio > now()
      and (v_pacote.data_vencimento is null
           or (a.data_hora_inicio at time zone 'America/Sao_Paulo')::date <= v_pacote.data_vencimento)
    order by a.data_hora_inicio, a.created_at
    for update of a
  loop
    if exists (
      select 1 from public.client_package_credits c
      where c.client_package_id = v_pacote.id and c.service_id = v_ag.service_id
        and c.quantidade_total - c.quantidade_usada - c.quantidade_reservada > 0
    ) then
      update public.appointments
         set client_package_id = v_pacote.id, tipo = 'pacote'
       where id = v_ag.id;
      v_total := v_total + 1;
    end if;
  end loop;

  return v_total;
end;
$$;

-- -----------------------------------------------------------------------------
-- Agenda (Fase 3): expediente, bloqueios, horários livres e RPCs de agendamento
-- Regras fixas (espelhadas em src/lib/agenda.ts):
--   * cliente agenda com no mínimo 30 min de antecedência; equipe, a partir de agora
--   * horizonte de 365 dias (agenda do ano todo)
--   * cliente pode ter no máximo 60 agendamentos futuros em aberto
--   * cliente sem crédito válido na data agenda como avulso; vender_pacote abate esses horários depois
--   * cliente cancela até 2 h antes; depois disso só a equipe
-- -----------------------------------------------------------------------------

-- Expediente semanal: 1 linha por barbeiro e dia da semana (0 = domingo ... 6 = sábado).
create table if not exists public.barber_hours (
  id               uuid primary key default gen_random_uuid(),
  barber_id        uuid not null references public.profiles (id) on delete cascade,
  dia_semana       smallint not null check (dia_semana between 0 and 6),
  hora_abertura    time not null,
  hora_fechamento  time not null,
  almoco_inicio    time,
  almoco_fim       time,
  ativo            boolean not null default true,
  created_at       timestamptz not null default now(),
  unique (barber_id, dia_semana),
  constraint barber_hours_periodo_ck check (hora_fechamento > hora_abertura),
  constraint barber_hours_almoco_ck check (
    (almoco_inicio is null and almoco_fim is null)
    or (almoco_inicio is not null and almoco_fim is not null
        and almoco_inicio >= hora_abertura and almoco_fim > almoco_inicio and almoco_fim <= hora_fechamento)
  )
);
comment on table public.barber_hours is 'Expediente semanal de cada barbeiro (com intervalo de almoço opcional).';
comment on column public.barber_hours.dia_semana is '0 = domingo ... 6 = sábado (mesmo padrão de extract(dow)).';

-- Folgas, feriados e bloqueios pontuais. barber_id nulo = barbearia inteira.
create table if not exists public.schedule_blocks (
  id          uuid primary key default gen_random_uuid(),
  barber_id   uuid references public.profiles (id) on delete cascade,
  inicio      timestamptz not null,
  fim         timestamptz not null,
  motivo      text not null check (char_length(btrim(motivo)) between 2 and 120),
  criado_por  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  constraint schedule_blocks_periodo_ck check (fim > inicio)
);
comment on column public.schedule_blocks.barber_id is 'Nulo = vale para a barbearia inteira (feriado, reforma...).';
create index if not exists schedule_blocks_periodo_idx on public.schedule_blocks using gist (tstzrange(inicio, fim, '[)'));
create index if not exists schedule_blocks_barber_idx on public.schedule_blocks (barber_id);

-- Auditoria de quem marcou e de quem finalizou/cancelou
alter table public.appointments add column if not exists criado_por uuid references public.profiles (id) on delete set null;
alter table public.appointments add column if not exists status_alterado_por uuid references public.profiles (id) on delete set null;
alter table public.appointments add column if not exists status_alterado_em timestamptz;

-- Confirmação pelo link do lembrete (WhatsApp) — 22/12/2026. Funções e grants no fim do arquivo.
-- Default volátil: o ADD COLUMN gera um token diferente para cada agendamento que já existe
alter table public.appointments add column if not exists confirmation_token uuid not null default gen_random_uuid();
alter table public.appointments add column if not exists confirmed_at timestamptz;
alter table public.appointments add column if not exists reminder_sent_at timestamptz;
do $$ begin
  alter table public.appointments add constraint appointments_confirmation_token_key unique (confirmation_token);
exception when duplicate_object or duplicate_table then null; end $$;
comment on column public.appointments.confirmation_token is 'Chave do link /confirmar/[token]. Não legível pela API (só via RPC).';
comment on column public.appointments.confirmed_at is 'Quando o cliente confirmou o horário pelo link do lembrete.';
comment on column public.appointments.reminder_sent_at is 'Quando o lembrete foi enviado (painel ou cron). Nulo = pendente.';

-- Lista (para clientes logados) de barbeiros ativos, sem expor contato.
-- atende = tem expediente cadastrado (aparece no agendamento online).
drop function if exists public.listar_barbeiros();
create function public.listar_barbeiros()
returns table (id uuid, nome_completo text, atende boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.nome_completo,
         exists (select 1 from public.barber_hours h where h.barber_id = p.id and h.ativo)
  from public.profiles p
  where p.role in ('barber', 'admin') and p.ativo
  order by p.nome_completo
$$;

-- Horários livres de [p_data_inicio, p_data_fim] para o serviço, 1 linha por (horário, barbeiro livre).
-- Slots em passos da duração do serviço a partir da abertura e do fim do almoço.
-- Não expõe nada de outros clientes: só "livre" ou não.
create or replace function public.horarios_disponiveis(
  p_service_id   uuid,
  p_data_inicio  date,
  p_data_fim     date,
  p_barber_id    uuid default null
)
returns table (data date, inicio timestamptz, fim timestamptz, barber_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  with cfg as (
    select make_interval(mins => s.duracao_minutos) as dur,
           greatest(p_data_inicio, public.hoje_sp()) as d0,
           least(p_data_fim, public.hoje_sp() + 365) as d1,
           now() + case when public.is_staff() then interval '0 minutes' else interval '30 minutes' end as minimo
    from public.services s
    where s.id = p_service_id and s.ativo and public.app_profile_id() is not null
  ),
  dias as (
    select cfg.d0 + n as dia
    from cfg, generate_series(0, cfg.d1 - cfg.d0) as n
  ),
  turnos as (
    select h.barber_id, d.dia, t.ini, t.fim
    from dias d
    join public.barber_hours h on h.dia_semana = extract(dow from d.dia) and h.ativo
    join public.profiles p on p.id = h.barber_id and p.role in ('barber', 'admin') and p.ativo
    cross join lateral (values
      (h.hora_abertura, coalesce(h.almoco_inicio, h.hora_fechamento)),
      (h.almoco_fim, h.hora_fechamento)
    ) as t (ini, fim)
    where (p_barber_id is null or h.barber_id = p_barber_id)
      and t.ini is not null and t.fim > t.ini
  ),
  slots as (
    select tu.barber_id, tu.dia,
           ((tu.dia + tu.ini) at time zone 'America/Sao_Paulo') + cfg.dur * n as ini
    from turnos tu
    cross join cfg
    cross join lateral generate_series(
      0, floor(extract(epoch from (tu.fim - tu.ini)) / extract(epoch from cfg.dur))::integer - 1
    ) as n
  )
  select s.dia, s.ini, s.ini + cfg.dur, s.barber_id
  from slots s
  cross join cfg
  where s.ini >= cfg.minimo
    and not exists (
      select 1 from public.appointments a
      where a.barber_id = s.barber_id
        and a.status = 'agendado'
        and tstzrange(a.data_hora_inicio, a.data_hora_fim, '[)') && tstzrange(s.ini, s.ini + cfg.dur, '[)')
    )
    and not exists (
      select 1 from public.schedule_blocks b
      where (b.barber_id is null or b.barber_id = s.barber_id)
        and tstzrange(b.inicio, b.fim, '[)') && tstzrange(s.ini, s.ini + cfg.dur, '[)')
    )
  order by s.ini, s.barber_id
$$;

-- Agenda um horário (cliente para si; equipe para qualquer cliente).
--   p_barber_id nulo  = sem preferência: escolhe o barbeiro livre com menos agendamentos no dia.
--   p_modo 'pacote'   = exige crédito válido para a data (reserva 1 via trigger);
--          'avulso'   = sem pacote;
--          'auto'     = usa pacote se houver crédito válido, senão avulso.
-- Pacote escolhido: o que vence primeiro (sem prazo por último), depois o mais antigo.
drop function if exists public.agendar_horario(uuid, timestamptz, uuid, text, uuid, text);

create or replace function public.agendar_horario(
  p_service_id    uuid,
  p_inicio        timestamptz,
  p_barber_id     uuid default null,
  p_modo          text default 'auto',
  p_client_id     uuid default null,
  p_observacao    text default null,
  p_valor_centavos integer default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_eu        uuid := public.app_profile_id();
  v_staff     boolean := public.is_staff();
  v_cliente   uuid;
  v_servico   public.services%rowtype;
  v_data      date;
  v_fim       timestamptz;
  v_barbeiro  uuid;
  v_pacote    uuid;
  v_venc      date;
  v_id        uuid;
begin
  if v_eu is null then
    raise exception 'É preciso estar logado para agendar.' using errcode = '42501';
  end if;
  if p_modo is null or p_modo not in ('auto', 'pacote', 'avulso') then
    raise exception 'Forma de agendamento inválida.' using errcode = '22023';
  end if;
  if p_inicio is null then
    raise exception 'Escolha um horário.' using errcode = '22023';
  end if;
  if p_valor_centavos is not null then
    if not v_staff then
      raise exception 'Somente a equipe define o valor do atendimento.' using errcode = '42501';
    end if;
    if p_valor_centavos < 0 or p_valor_centavos > 10000000 then
      raise exception 'Valor inválido.' using errcode = '22023';
    end if;
  end if;

  if v_staff then
    if p_client_id is null then
      raise exception 'Escolha o cliente.' using errcode = '22023';
    end if;
    v_cliente := p_client_id;
  else
    if public.app_role() <> 'client' or (p_client_id is not null and p_client_id <> v_eu) then
      raise exception 'Você só pode agendar para você mesmo.' using errcode = '42501';
    end if;
    v_cliente := v_eu;
  end if;

  -- Trava o cliente: serializa agendamentos simultâneos do mesmo cliente (ex.: duas abas)
  perform 1 from public.profiles where id = v_cliente and role = 'client' and ativo for update;
  if not found then
    raise exception 'Cliente não encontrado ou inativo.' using errcode = 'P0002';
  end if;

  select * into v_servico from public.services where id = p_service_id and ativo;
  if not found then
    raise exception 'Serviço indisponível.' using errcode = 'P0002';
  end if;

  v_data := (p_inicio at time zone 'America/Sao_Paulo')::date;
  v_fim := p_inicio + make_interval(mins => v_servico.duracao_minutos);

  if not v_staff then
    if (select count(*) from public.appointments a
        where a.client_id = v_cliente and a.status = 'agendado' and a.data_hora_inicio > now()) >= 60 then
      raise exception 'Você já tem 60 horários marcados. Cancele um deles ou fale com a barbearia.' using errcode = 'P0001';
    end if;
  end if;

  if exists (
    select 1 from public.appointments a
    where a.client_id = v_cliente and a.status = 'agendado'
      and tstzrange(a.data_hora_inicio, a.data_hora_fim, '[)') && tstzrange(p_inicio, v_fim, '[)')
  ) then
    raise exception 'Já existe um agendamento deste cliente nesse horário.' using errcode = 'P0001';
  end if;

  -- O horário precisa estar livre na grade (expediente, almoço, folgas e outros agendamentos)
  select h.barber_id into v_barbeiro
  from public.horarios_disponiveis(p_service_id, v_data, v_data, p_barber_id) h
  where h.inicio = p_inicio
  order by (
    select count(*) from public.appointments a
    where a.barber_id = h.barber_id and a.status = 'agendado'
      and (a.data_hora_inicio at time zone 'America/Sao_Paulo')::date = v_data
  ), random()
  limit 1;

  if v_barbeiro is null then
    raise exception 'Este horário não está mais disponível. Escolha outro.' using errcode = 'P0001';
  end if;

  if p_modo in ('auto', 'pacote') then
    select cp.id into v_pacote
    from public.client_packages cp
    join public.client_package_credits c on c.client_package_id = cp.id and c.service_id = p_service_id
    where cp.client_id = v_cliente
      and cp.status = 'ativo'
      and c.quantidade_total - c.quantidade_usada - c.quantidade_reservada > 0
      and (cp.data_vencimento is null or cp.data_vencimento >= v_data)
    order by cp.data_vencimento nulls last, cp.data_pagamento, cp.created_at
    limit 1
    for update of cp;

    -- Cliente sem crédito válido na data (sem pacote, sem saldo ou depois do vencimento): entra como
    -- avulso — se renovar o pacote antes, vender_pacote abate o horário automaticamente.
    -- A equipe que escolheu "pacote" explicitamente continua recebendo o motivo.
    if v_pacote is null and p_modo = 'pacote' and v_staff then
      -- Diferencia "sem saldo" de "saldo que vence antes da data escolhida"
      select max(cp.data_vencimento) into v_venc
      from public.client_packages cp
      join public.client_package_credits c on c.client_package_id = cp.id and c.service_id = p_service_id
      where cp.client_id = v_cliente and cp.status = 'ativo'
        and c.quantidade_total - c.quantidade_usada - c.quantidade_reservada > 0;
      if v_venc is not null then
        raise exception 'O pacote vence em % — escolha uma data até o vencimento.',
          to_char(v_venc, 'DD/MM/YYYY') using errcode = 'P0001';
      end if;
      raise exception 'Sem crédito disponível no pacote para este serviço.' using errcode = 'P0001';
    end if;
  end if;

  begin
    -- Os triggers validam o pacote, reservam 1 crédito e congelam o preço de tabela do avulso
    insert into public.appointments (
      client_id, barber_id, service_id, client_package_id, data_hora_inicio, data_hora_fim,
      tipo, observacao, criado_por, valor_centavos
    ) values (
      v_cliente, v_barbeiro, p_service_id, v_pacote, p_inicio, v_fim,
      case when v_pacote is null then 'avulso'::public.tipo_agendamento else 'pacote'::public.tipo_agendamento end,
      case when v_staff then nullif(left(btrim(p_observacao), 300), '') end,
      v_eu,
      case when v_pacote is null and v_staff then p_valor_centavos end
    )
    returning id into v_id;
  exception when exclusion_violation then
    raise exception 'Este horário acabou de ser ocupado. Escolha outro.' using errcode = 'P0001';
  end;

  return v_id;
end;
$$;

-- Cancela (libera a reserva do crédito via trigger). Cliente: só o próprio e até 2 h antes.
create or replace function public.cancelar_agendamento(p_appointment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_eu     uuid := public.app_profile_id();
  v_staff  boolean := public.is_staff();
  v_ag     public.appointments%rowtype;
begin
  if v_eu is null then
    raise exception 'É preciso estar logado.' using errcode = '42501';
  end if;

  select * into v_ag from public.appointments where id = p_appointment_id for update;
  if not found or (not v_staff and v_ag.client_id <> v_eu) then
    raise exception 'Agendamento não encontrado.' using errcode = 'P0002';
  end if;
  if v_ag.status <> 'agendado' then
    raise exception 'Este agendamento já foi %.', case v_ag.status
      when 'concluido' then 'concluído'
      when 'cancelado' then 'cancelado'
      else 'marcado como falta' end
      using errcode = 'P0001';
  end if;
  if not v_staff and v_ag.data_hora_inicio - now() < interval '2 hours' then
    raise exception 'Cancelamentos pelo app só até 2 horas antes. Fale com a barbearia.' using errcode = 'P0001';
  end if;

  update public.appointments
     set status = 'cancelado', status_alterado_por = v_eu, status_alterado_em = now()
   where id = p_appointment_id;
end;
$$;

-- Equipe: conclui (reserva -> usada + log de consumo, via trigger) ou marca falta (libera a reserva).
--   p_na_caderneta (só avulso): o valor vai para a caderneta do cliente em vez do caixa (pagar depois).
drop function if exists public.finalizar_agendamento(uuid, public.status_agendamento);
drop function if exists public.finalizar_agendamento(uuid, public.status_agendamento, integer, public.forma_pagamento);

create or replace function public.finalizar_agendamento(
  p_appointment_id          uuid,
  p_status                  public.status_agendamento,
  p_valor_cobrado_centavos  integer default null,
  p_forma_pagamento         public.forma_pagamento default null,
  p_na_caderneta            boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ag        public.appointments%rowtype;
  v_valor     integer;
  v_caderneta boolean := coalesce(p_na_caderneta, false);
begin
  if not public.is_staff() then
    raise exception 'Apenas a equipe pode finalizar atendimentos.' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('concluido', 'nao_compareceu') then
    raise exception 'Status inválido.' using errcode = '22023';
  end if;

  select * into v_ag from public.appointments where id = p_appointment_id for update;
  if not found then
    raise exception 'Agendamento não encontrado.' using errcode = 'P0002';
  end if;
  if v_ag.status <> 'agendado' then
    raise exception 'Este agendamento já foi finalizado.' using errcode = 'P0001';
  end if;
  if (v_ag.data_hora_inicio at time zone 'America/Sao_Paulo')::date > public.hoje_sp() then
    raise exception 'Só é possível finalizar atendimentos de hoje ou de dias anteriores.' using errcode = 'P0001';
  end if;

  if v_caderneta and (p_status <> 'concluido' or v_ag.tipo <> 'avulso') then
    raise exception 'Só atendimento avulso concluído pode ir para a caderneta.' using errcode = '22023';
  end if;
  if v_caderneta and p_forma_pagamento is not null then
    raise exception 'Na caderneta a forma de pagamento é escolhida só ao receber.' using errcode = '22023';
  end if;

  if p_status = 'concluido' and v_ag.tipo = 'avulso' then
    -- Sem valor informado: cobra o valor combinado no agendamento
    v_valor := coalesce(p_valor_cobrado_centavos, v_ag.valor_centavos, v_ag.preco_tabela_centavos, 0);
    if v_valor < 0 or v_valor > 10000000 then
      raise exception 'Valor cobrado inválido.' using errcode = '22023';
    end if;
    if v_caderneta and v_valor = 0 then
      raise exception 'Informe um valor maior que zero para lançar na caderneta.' using errcode = '22023';
    end if;
    update public.appointments
       set status = p_status, status_alterado_por = public.app_profile_id(), status_alterado_em = now(),
           valor_cobrado_centavos = v_valor, forma_pagamento = p_forma_pagamento, na_caderneta = v_caderneta
     where id = p_appointment_id;
    if v_caderneta then
      insert into public.tab_entries (
        client_id, tipo, service_id, appointment_id, barber_id, descricao, quantidade,
        valor_unitario_centavos, valor_total_centavos, data_hora, registrado_por
      )
      select v_ag.client_id, 'servico', s.id, v_ag.id, v_ag.barber_id, s.nome, 1,
             v_valor, v_valor, v_ag.data_hora_inicio, public.app_profile_id()
      from public.services s where s.id = v_ag.service_id;
    end if;
    return;
  end if;

  if p_status = 'concluido' and (p_valor_cobrado_centavos is not null or p_forma_pagamento is not null) then
    raise exception 'Atendimento de pacote não tem cobrança: o crédito do pacote é consumido.' using errcode = '22023';
  end if;

  update public.appointments
     set status = p_status, status_alterado_por = public.app_profile_id(), status_alterado_em = now()
   where id = p_appointment_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Feriados nacionais pré-bloqueados (2026–2028) e desbloqueio rápido
-- -----------------------------------------------------------------------------

-- Registro de quais feriados já foram carregados: reexecutar o script não duplica o bloqueio
-- nem recria um feriado que a equipe desbloqueou de propósito.
create table if not exists public.feriados_nacionais_carga (
  data          date primary key,
  nome          text not null,
  carregado_em  timestamptz not null default now()
);
comment on table public.feriados_nacionais_carga is
  'Feriados nacionais já lançados em schedule_blocks. Apagar a linha faz a próxima carga lançar o feriado de novo.';
alter table public.feriados_nacionais_carga enable row level security;

with feriados (data, nome) as (
  values
    (date '2026-01-01', 'Confraternização Universal'),
    (date '2026-04-03', 'Sexta-feira Santa'),
    (date '2026-04-21', 'Tiradentes'),
    (date '2026-05-01', 'Dia do Trabalho'),
    (date '2026-09-07', 'Independência do Brasil'),
    (date '2026-10-12', 'Nossa Senhora Aparecida'),
    (date '2026-11-02', 'Finados'),
    (date '2026-11-15', 'Proclamação da República'),
    (date '2026-11-20', 'Dia Nacional de Zumbi e da Consciência Negra'),
    (date '2026-12-25', 'Natal'),
    (date '2027-01-01', 'Confraternização Universal'),
    (date '2027-03-26', 'Sexta-feira Santa'),
    (date '2027-04-21', 'Tiradentes'),
    (date '2027-05-01', 'Dia do Trabalho'),
    (date '2027-09-07', 'Independência do Brasil'),
    (date '2027-10-12', 'Nossa Senhora Aparecida'),
    (date '2027-11-02', 'Finados'),
    (date '2027-11-15', 'Proclamação da República'),
    (date '2027-11-20', 'Dia Nacional de Zumbi e da Consciência Negra'),
    (date '2027-12-25', 'Natal'),
    (date '2028-01-01', 'Confraternização Universal'),
    (date '2028-04-14', 'Sexta-feira Santa'),
    (date '2028-04-21', 'Tiradentes'),
    (date '2028-05-01', 'Dia do Trabalho'),
    (date '2028-09-07', 'Independência do Brasil'),
    (date '2028-10-12', 'Nossa Senhora Aparecida'),
    (date '2028-11-02', 'Finados'),
    (date '2028-11-15', 'Proclamação da República'),
    (date '2028-11-20', 'Dia Nacional de Zumbi e da Consciência Negra'),
    (date '2028-12-25', 'Natal')
),
novos as (
  insert into public.feriados_nacionais_carga (data, nome)
  select f.data, f.nome from feriados f
  on conflict (data) do nothing
  returning data, nome
)
insert into public.schedule_blocks (barber_id, inicio, fim, motivo)
select null,
       n.data::timestamp at time zone 'America/Sao_Paulo',
       (n.data + 1)::timestamp at time zone 'America/Sao_Paulo',
       'Feriado: ' || n.nome
from novos n
where not exists (  -- já bloqueado à mão (barbearia inteira, dia inteiro)
  select 1 from public.schedule_blocks b
  where b.barber_id is null
    and b.inicio <= n.data::timestamp at time zone 'America/Sao_Paulo'
    and b.fim >= (n.data + 1)::timestamp at time zone 'America/Sao_Paulo'
);

-- Libera um bloqueio num dia (ou o bloqueio inteiro, se p_data for nulo).
--   p_barber_id nulo   = libera para todos que o bloqueio atinge (bloqueio geral: só admin).
--   p_barber_id = X    = abre só a agenda de X; num bloqueio da barbearia inteira, os demais
--                        barbeiros continuam bloqueados (o bloqueio geral vira um por barbeiro).
-- Barbeiro só libera a própria agenda; admin libera qualquer uma.
-- Partes do bloqueio fora do dia escolhido continuam valendo.
create or replace function public.desbloquear_dia(
  p_block_id   uuid,
  p_data       date default null,
  p_barber_id  uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_eu     uuid := public.app_profile_id();
  v_admin  boolean := public.is_admin();
  v_b      public.schedule_blocks%rowtype;
  v_ini    timestamptz;
  v_fim    timestamptz;
begin
  if not public.is_staff() then
    raise exception 'Apenas a equipe pode alterar bloqueios.' using errcode = '42501';
  end if;

  select * into v_b from public.schedule_blocks where id = p_block_id for update;
  if not found then
    raise exception 'Bloqueio não encontrado (talvez já tenha sido removido).' using errcode = 'P0002';
  end if;

  if not v_admin then
    if coalesce(p_barber_id, v_b.barber_id) is distinct from v_eu
       or (v_b.barber_id is not null and v_b.barber_id <> v_eu) then
      raise exception 'Você só pode abrir a sua própria agenda.' using errcode = '42501';
    end if;
  end if;
  if p_barber_id is not null and v_b.barber_id is not null and v_b.barber_id <> p_barber_id then
    raise exception 'Este bloqueio é de outro barbeiro.' using errcode = '22023';
  end if;
  if p_barber_id is not null and v_b.barber_id is null and not exists (
    select 1 from public.profiles where id = p_barber_id and role in ('barber', 'admin') and ativo
  ) then
    raise exception 'Barbeiro inválido.' using errcode = 'P0002';
  end if;

  -- Trecho liberado: o dia pedido (no fuso da barbearia) dentro do bloqueio
  if p_data is null then
    v_ini := v_b.inicio;
    v_fim := v_b.fim;
  else
    v_ini := greatest(v_b.inicio, p_data::timestamp at time zone 'America/Sao_Paulo');
    v_fim := least(v_b.fim, (p_data + 1)::timestamp at time zone 'America/Sao_Paulo');
    if v_fim <= v_ini then
      raise exception 'Este bloqueio não vale para o dia escolhido.' using errcode = '22023';
    end if;
  end if;

  delete from public.schedule_blocks where id = v_b.id;

  -- Partes antes/depois do trecho liberado continuam bloqueadas
  if v_b.inicio < v_ini then
    insert into public.schedule_blocks (barber_id, inicio, fim, motivo, criado_por)
    values (v_b.barber_id, v_b.inicio, v_ini, v_b.motivo, v_b.criado_por);
  end if;
  if v_fim < v_b.fim then
    insert into public.schedule_blocks (barber_id, inicio, fim, motivo, criado_por)
    values (v_b.barber_id, v_fim, v_b.fim, v_b.motivo, v_b.criado_por);
  end if;

  -- Bloqueio geral aberto para um barbeiro só: os outros seguem bloqueados no trecho
  if v_b.barber_id is null and p_barber_id is not null then
    insert into public.schedule_blocks (barber_id, inicio, fim, motivo, criado_por)
    select p.id, v_ini, v_fim, v_b.motivo, v_b.criado_por
    from public.profiles p
    where p.role in ('barber', 'admin') and p.ativo and p.id <> p_barber_id;
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Painel do proprietário (Fase 4)
-- -----------------------------------------------------------------------------

-- Preço do avulso congelado no agendamento (base da receita de avulsos).
alter table public.appointments add column if not exists valor_centavos integer;
do $$ begin
  alter table public.appointments
    add constraint appointments_valor_ck check (
      (tipo = 'avulso' and (valor_centavos is null or valor_centavos >= 0))
      or (tipo = 'pacote' and valor_centavos is null)
    );
exception when duplicate_object then null; end $$;
-- Cobrança do avulso (16/12/2026): preço de tabela, valor cobrado e forma de pagamento na conclusão
alter table public.appointments add column if not exists preco_tabela_centavos integer;
alter table public.appointments add column if not exists valor_cobrado_centavos integer;
alter table public.appointments add column if not exists forma_pagamento public.forma_pagamento;

comment on column public.appointments.valor_centavos is
  'Valor combinado do avulso no agendamento (preço de tabela do dia ou o valor ajustado pela equipe). Nulo em pacote. Só admin lê.';
comment on column public.appointments.preco_tabela_centavos is
  'Preço de tabela do serviço no momento do agendamento (base do desconto). Nulo em pacote. Só admin lê.';
comment on column public.appointments.valor_cobrado_centavos is
  'Valor efetivamente cobrado na conclusão do avulso (entra no caixa). Só admin lê.';
comment on column public.appointments.forma_pagamento is
  'Forma de pagamento informada na conclusão do avulso. Só admin lê.';

-- Avulsos já existentes: preço de tabela = valor congelado; concluídos antigos = cobrado pelo valor congelado
update public.appointments
   set preco_tabela_centavos = valor_centavos
 where tipo = 'avulso' and preco_tabela_centavos is null and valor_centavos is not null;
update public.appointments
   set valor_cobrado_centavos = valor_centavos
 where tipo = 'avulso' and status = 'concluido' and valor_cobrado_centavos is null and valor_centavos is not null;

do $$ begin
  alter table public.appointments
    add constraint appointments_cobranca_ck check (
      (tipo = 'pacote' and preco_tabela_centavos is null and valor_cobrado_centavos is null and forma_pagamento is null)
      or (tipo = 'avulso'
          and (preco_tabela_centavos is null or preco_tabela_centavos >= 0)
          and (valor_cobrado_centavos is null or valor_cobrado_centavos >= 0)
          and ((valor_cobrado_centavos is null and forma_pagamento is null) or status = 'concluido'))
    );
exception when duplicate_object then null; end $$;

-- Avulso concluído "para pagar depois" (17/12/2026): o valor vai para tab_entries e NÃO entra no caixa
alter table public.appointments add column if not exists na_caderneta boolean not null default false;
comment on column public.appointments.na_caderneta is
  'Avulso concluído e lançado na caderneta: fora do caixa (a entrada é o pagamento em tab_payments), mas conta na cadeira.';
do $$ begin
  alter table public.appointments
    add constraint appointments_na_caderneta_ck check (
      not na_caderneta or (tipo = 'avulso' and status = 'concluido' and forma_pagamento is null)
    );
exception when duplicate_object then null; end $$;

-- Faturamento do período (datas inclusivas). Somente admin.
--   pacotes: vendas com data_pagamento no período (inclui renovações e migrações da caderneta)
--   avulsos: agendamentos avulsos CONCLUÍDOS e pagos na hora, pelo valor cobrado
--   produtos: vendas de balcão no período; cadernetas: pagamentos recebidos (data_pagamento)
drop function if exists public.painel_financeiro(date, date);

create or replace function public.painel_financeiro(p_inicio date, p_fim date)
returns table (
  receita_pacotes_centavos  bigint,
  pacotes_vendidos          integer,
  receita_avulsos_centavos  bigint,
  avulsos_concluidos        integer,
  pacotes_por_forma         jsonb,
  receita_produtos_centavos bigint,
  vendas_produtos           integer,
  receita_cadernetas_centavos bigint,
  cadernetas_recebidas      integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Somente administradores veem o faturamento.' using errcode = '42501';
  end if;
  if p_inicio is null or p_fim is null or p_fim < p_inicio or p_fim - p_inicio > 366 then
    raise exception 'Período inválido.' using errcode = '22023';
  end if;

  return query
  with pac as (
    select cp.forma_pagamento as forma,
           count(*)::integer as qtd,
           coalesce(sum(cp.valor_pago_centavos), 0)::bigint as total
    from public.client_packages cp
    where cp.data_pagamento between p_inicio and p_fim
    group by cp.forma_pagamento
  ), av as (
    select count(*)::integer as qtd,
           coalesce(sum(coalesce(a.valor_cobrado_centavos, a.valor_centavos)), 0)::bigint as total
    from public.appointments a
    where a.tipo = 'avulso'
      and a.status = 'concluido'
      and not a.na_caderneta
      and a.data_hora_inicio >= (p_inicio::timestamp at time zone 'America/Sao_Paulo')
      and a.data_hora_inicio <  ((p_fim + 1)::timestamp at time zone 'America/Sao_Paulo')
  ), prod as (
    select count(*)::integer as qtd, coalesce(sum(v.valor_total_centavos), 0)::bigint as total
    from public.product_sales v
    where v.data_hora >= (p_inicio::timestamp at time zone 'America/Sao_Paulo')
      and v.data_hora <  ((p_fim + 1)::timestamp at time zone 'America/Sao_Paulo')
  ), cad as (
    select count(*)::integer as qtd, coalesce(sum(t.valor_pago_centavos), 0)::bigint as total
    from public.tab_payments t
    where t.data_pagamento between p_inicio and p_fim
  )
  select coalesce((select sum(pac.total) from pac), 0)::bigint,
         coalesce((select sum(pac.qtd) from pac), 0)::integer,
         av.total,
         av.qtd,
         coalesce(
           (select jsonb_object_agg(pac.forma, jsonb_build_object('quantidade', pac.qtd, 'total_centavos', pac.total)) from pac),
           '{}'::jsonb
         ),
         prod.total, prod.qtd, cad.total, cad.qtd
  from av, prod, cad;
end;
$$;

-- Valor pago dos pacotes de um cliente: só o próprio cliente ou o admin.
-- (A coluna valor_pago_centavos não é legível pela API; barbeiro não vê valores.)
create or replace function public.valores_pacotes(p_client_id uuid)
returns table (id uuid, valor_pago_centavos integer)
language sql
stable
security definer
set search_path = ''
as $$
  select cp.id, cp.valor_pago_centavos
  from public.client_packages cp
  where cp.client_id = p_client_id
    and (public.is_admin() or p_client_id = public.app_profile_id())
$$;

-- Observações internas dos agendamentos: só a equipe (o cliente não lê a coluna).
create or replace function public.observacoes_agendamentos(p_ids uuid[])
returns table (id uuid, observacao text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.observacao
  from public.appointments a
  where a.id = any (p_ids)
    and a.observacao is not null
    and public.is_staff()
$$;

-- -----------------------------------------------------------------------------
-- Serviços, caixa diário, desempenho por cadeira e mini-calendário (16/12/2026)
-- -----------------------------------------------------------------------------

-- Valor combinado dos avulsos AINDA EM ABERTO (pré-preenche a conclusão). Equipe.
-- Não expõe receita: concluídos/cancelados não entram.
create or replace function public.valores_agendamentos_abertos(p_ids uuid[])
returns table (id uuid, valor_centavos integer, preco_tabela_centavos integer)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, coalesce(a.valor_centavos, a.preco_tabela_centavos, s.preco_avulso_centavos),
         coalesce(a.preco_tabela_centavos, s.preco_avulso_centavos)
  from public.appointments a
  join public.services s on s.id = a.service_id
  where a.id = any (p_ids)
    and a.tipo = 'avulso'
    and a.status = 'agendado'
    and public.is_staff()
$$;

-- -----------------------------------------------------------------------------
-- Serviços: excluir (nunca usado) ou desativar (com histórico). Somente admin.
-- -----------------------------------------------------------------------------
create or replace function public.remover_servico(p_service_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Somente administradores gerenciam serviços.' using errcode = '42501';
  end if;

  perform 1 from public.services where id = p_service_id for update;
  if not found then
    raise exception 'Serviço não encontrado.' using errcode = 'P0002';
  end if;

  if exists (select 1 from public.package_template_items where service_id = p_service_id)
     or exists (select 1 from public.client_package_credits where service_id = p_service_id)
     or exists (select 1 from public.appointments where service_id = p_service_id)
     or exists (select 1 from public.package_usage_logs where service_id = p_service_id)
     or exists (select 1 from public.tab_entries where service_id = p_service_id) then
    update public.services set ativo = false where id = p_service_id;
    return 'desativado';
  end if;

  delete from public.services where id = p_service_id;
  return 'excluido';
end;
$$;

-- -----------------------------------------------------------------------------
-- Caixa (regime de caixa). Somente admin. Datas inclusivas, no máx. 366 dias.
--    Entradas = avulsos CONCLUÍDOS no período (valor efetivamente cobrado, pela data do atendimento)
--             + pacotes PAGOS no período (valor_pago_centavos, pela data_pagamento)
--             + vendas de produtos/bebidas pagas na hora (origem 'produto')
--             + cadernetas RECEBIDAS no período (origem 'caderneta', pela data_pagamento).
--    Atendimento que consome crédito de pacote NÃO é entrada (o dinheiro entrou na venda do pacote).
--    Serviço/produto lançado na caderneta NÃO é entrada no dia do consumo: só o pagamento é.
-- -----------------------------------------------------------------------------
create or replace function public.caixa_extrato(p_inicio date, p_fim date)
returns table (
  id                     uuid,
  origem                 text,
  data                   date,
  momento                timestamptz,
  cliente                text,
  descricao              text,
  profissional           text,
  forma_pagamento        public.forma_pagamento,
  valor_centavos         integer,
  valor_tabela_centavos  integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Somente administradores veem o caixa.' using errcode = '42501';
  end if;
  if p_inicio is null or p_fim is null or p_fim < p_inicio or p_fim - p_inicio > 366 then
    raise exception 'Período inválido.' using errcode = '22023';
  end if;

  return query
  select * from (
    select a.id, 'avulso'::text,
           (a.data_hora_inicio at time zone 'America/Sao_Paulo')::date,
           a.data_hora_inicio,
           c.nome_completo, s.nome, b.nome_completo,
           a.forma_pagamento,
           coalesce(a.valor_cobrado_centavos, a.valor_centavos, 0),
           coalesce(a.preco_tabela_centavos, a.valor_centavos)
    from public.appointments a
    join public.services s on s.id = a.service_id
    join public.profiles c on c.id = a.client_id
    left join public.profiles b on b.id = a.barber_id
    where a.tipo = 'avulso'
      and a.status = 'concluido'
      and not a.na_caderneta
      and a.data_hora_inicio >= (p_inicio::timestamp at time zone 'America/Sao_Paulo')
      and a.data_hora_inicio <  ((p_fim + 1)::timestamp at time zone 'America/Sao_Paulo')

    union all

    select cp.id, 'pacote'::text,
           cp.data_pagamento,
           -- venda registrada no próprio dia: hora real; pagamento retroativo: meio-dia da data paga
           case when (cp.created_at at time zone 'America/Sao_Paulo')::date = cp.data_pagamento
                then cp.created_at
                else (cp.data_pagamento + time '12:00') at time zone 'America/Sao_Paulo' end,
           c.nome_completo, cp.nome_pacote_snapshot, r.nome_completo,
           cp.forma_pagamento,
           cp.valor_pago_centavos,
           null::integer
    from public.client_packages cp
    join public.profiles c on c.id = cp.client_id
    left join public.profiles r on r.id = cp.registrado_por
    where cp.data_pagamento between p_inicio and p_fim

    union all

    select v.id, 'produto'::text,
           (v.data_hora at time zone 'America/Sao_Paulo')::date,
           v.data_hora,
           coalesce(c.nome_completo, 'Balcão'), it.descricao, r.nome_completo,
           v.forma_pagamento,
           v.valor_total_centavos,
           it.tabela
    from public.product_sales v
    cross join lateral (
      select string_agg(i.quantidade || 'x ' || i.descricao, ', ' order by i.descricao) as descricao,
             sum(i.quantidade * i.preco_tabela_centavos)::integer as tabela
      from public.product_sale_items i where i.sale_id = v.id
    ) it
    left join public.profiles c on c.id = v.client_id
    left join public.profiles r on r.id = v.registrado_por
    where v.data_hora >= (p_inicio::timestamp at time zone 'America/Sao_Paulo')
      and v.data_hora <  ((p_fim + 1)::timestamp at time zone 'America/Sao_Paulo')

    union all

    select t.id, 'caderneta'::text,
           t.data_pagamento,
           case when (t.created_at at time zone 'America/Sao_Paulo')::date = t.data_pagamento
                then t.created_at
                else (t.data_pagamento + time '12:00') at time zone 'America/Sao_Paulo' end,
           c.nome_completo, 'Pagamento de Caderneta — ' || c.nome_completo, r.nome_completo,
           t.forma_pagamento,
           t.valor_pago_centavos,
           t.valor_pago_centavos + t.desconto_centavos
    from public.tab_payments t
    join public.profiles c on c.id = t.client_id
    left join public.profiles r on r.id = t.recebido_por
    where t.data_pagamento between p_inicio and p_fim
  ) e
  order by 4, 2;
end;
$$;

-- Totais do caixa por origem e forma de pagamento (forma nula = avulso concluído sem forma informada).
create or replace function public.caixa_resumo(p_inicio date, p_fim date)
returns table (
  origem                  text,
  forma_pagamento         public.forma_pagamento,
  quantidade              integer,
  total_centavos          bigint,
  total_tabela_centavos   bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select e.origem, e.forma_pagamento, count(*)::integer, sum(e.valor_centavos)::bigint,
         sum(coalesce(e.valor_tabela_centavos, e.valor_centavos))::bigint
  from public.caixa_extrato(p_inicio, p_fim) e
  group by e.origem, e.forma_pagamento
  order by 1, 2
$$;

-- -----------------------------------------------------------------------------
-- Desempenho por cadeira. Somente admin.
--   minutos_trabalhados: duração dos agendamentos CONCLUÍDOS (pacote e avulso) + baixas rápidas
--                        (consumo sem agendamento, não estornado: duração atual do serviço)
--                        + serviços lançados direto na caderneta com o profissional informado.
--                        Avulso concluído "na caderneta" conta como qualquer outro concluído.
--   minutos_capacidade:  expediente semanal atual de cada dia do período, sem almoço,
--                        descontando folgas/bloqueios do barbeiro e da barbearia inteira
-- -----------------------------------------------------------------------------
create or replace function public.desempenho_cadeiras(p_inicio date, p_fim date)
returns table (
  barber_id            uuid,
  nome                 text,
  minutos_trabalhados  integer,
  minutos_capacidade   integer,
  atendimentos         integer,
  pacote               integer,
  avulso               integer,
  por_servico          jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Somente administradores veem o desempenho da equipe.' using errcode = '42501';
  end if;
  if p_inicio is null or p_fim is null or p_fim < p_inicio or p_fim - p_inicio > 366 then
    raise exception 'Período inválido.' using errcode = '22023';
  end if;

  return query
  with periodo as (
    select (p_inicio::timestamp at time zone 'America/Sao_Paulo') as ini,
           ((p_fim + 1)::timestamp at time zone 'America/Sao_Paulo') as fim
  ),
  feitos as (
    select a.barber_id, a.service_id, a.tipo::text as tipo,
           extract(epoch from (a.data_hora_fim - a.data_hora_inicio)) / 60 as minutos
    from public.appointments a, periodo pe
    where a.status = 'concluido'
      and a.data_hora_inicio >= pe.ini and a.data_hora_inicio < pe.fim

    union all

    select l.barber_id, l.service_id, 'pacote', s.duracao_minutos
    from public.package_usage_logs l
    join public.services s on s.id = l.service_id
    cross join periodo pe
    where l.tipo_movimentacao = 'consumo'
      and l.appointment_id is null
      and l.barber_id is not null
      and l.data_hora >= pe.ini and l.data_hora < pe.fim
      and not exists (select 1 from public.package_usage_logs e where e.estorno_de = l.id)

    union all

    select t.barber_id, t.service_id, 'avulso', s.duracao_minutos
    from public.tab_entries t
    join public.services s on s.id = t.service_id
    cross join periodo pe
    cross join lateral generate_series(1, t.quantidade)
    where t.tipo = 'servico'
      and t.appointment_id is null
      and t.barber_id is not null
      and t.data_hora >= pe.ini and t.data_hora < pe.fim
  ),
  equipe as (
    select p.id, p.nome_completo
    from public.profiles p
    where p.role in ('barber', 'admin')
      and (p.ativo or exists (select 1 from feitos f where f.barber_id = p.id))
  ),
  turnos as (
    select h.barber_id,
           tstzrange((d.dia + t.ini) at time zone 'America/Sao_Paulo',
                     (d.dia + t.fim) at time zone 'America/Sao_Paulo', '[)') as r
    from generate_series(p_inicio, p_fim, interval '1 day') as g (d)
    cross join lateral (select g.d::date as dia) d
    join public.barber_hours h on h.dia_semana = extract(dow from d.dia) and h.ativo
    cross join lateral (values
      (h.hora_abertura, coalesce(h.almoco_inicio, h.hora_fechamento)),
      (h.almoco_fim, h.hora_fechamento)
    ) as t (ini, fim)
    where t.ini is not null and t.fim > t.ini
  ),
  expediente as (
    select t.barber_id, range_agg(t.r) as mr from turnos t group by t.barber_id
  ),
  bloqueios as (
    select q.id as barber_id, range_agg(tstzrange(b.inicio, b.fim, '[)')) as mr
    from equipe q
    join public.schedule_blocks b on (b.barber_id is null or b.barber_id = q.id)
    cross join periodo pe
    where b.inicio < pe.fim and b.fim > pe.ini
    group by q.id
  ),
  capacidade as (
    select x.barber_id,
           coalesce((select sum(extract(epoch from (upper(r) - lower(r))))
                     from unnest(x.mr - coalesce(bl.mr, '{}'::tstzmultirange)) as r), 0) / 60 as minutos
    from expediente x
    left join bloqueios bl on bl.barber_id = x.barber_id
  ),
  por_servico as (
    select f.barber_id,
           jsonb_agg(jsonb_build_object('servico', s.nome, 'quantidade', f.qtd,
                                        'pacote', f.pac, 'avulso', f.avu)
                     order by f.qtd desc, s.nome) as lista
    from (
      select f.barber_id, f.service_id, count(*)::integer as qtd,
             count(*) filter (where f.tipo = 'pacote')::integer as pac,
             count(*) filter (where f.tipo = 'avulso')::integer as avu
      from feitos f group by f.barber_id, f.service_id
    ) f
    join public.services s on s.id = f.service_id
    group by f.barber_id
  )
  select q.id, q.nome_completo,
         coalesce((select round(sum(f.minutos)) from feitos f where f.barber_id = q.id), 0)::integer,
         coalesce((select round(c.minutos) from capacidade c where c.barber_id = q.id), 0)::integer,
         (select count(*) from feitos f where f.barber_id = q.id)::integer,
         (select count(*) from feitos f where f.barber_id = q.id and f.tipo = 'pacote')::integer,
         (select count(*) from feitos f where f.barber_id = q.id and f.tipo = 'avulso')::integer,
         coalesce((select ps.lista from por_servico ps where ps.barber_id = q.id), '[]'::jsonb)
  from equipe q
  order by q.nome_completo;
end;
$$;

-- -----------------------------------------------------------------------------
-- Produtos e bebidas: exclusão e venda de balcão
-- -----------------------------------------------------------------------------

-- Exclui (nunca vendido) ou desativa (com histórico). Somente admin.
create or replace function public.remover_produto(p_product_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Somente administradores gerenciam produtos.' using errcode = '42501';
  end if;

  perform 1 from public.products where id = p_product_id for update;
  if not found then
    raise exception 'Produto não encontrado.' using errcode = 'P0002';
  end if;

  if exists (select 1 from public.product_sale_items where product_id = p_product_id)
     or exists (select 1 from public.tab_entries where product_id = p_product_id) then
    update public.products set ativo = false where id = p_product_id;
    return 'desativado';
  end if;

  delete from public.products where id = p_product_id;
  return 'excluido';
end;
$$;

-- Venda paga na hora (balcão ou vinculada a um cliente): entra no caixa de hoje. Equipe.
--   p_itens = '[{"product_id": "...", "quantidade": 2, "valor_unitario_centavos": 1000}, ...]'
--             (valor_unitario_centavos ausente = preço de tabela)
--   p_request_id: repetir a chamada com o mesmo id devolve a mesma venda, sem duplicar.
create or replace function public.vender_produtos(
  p_itens              jsonb,
  p_forma_pagamento    public.forma_pagamento,
  p_request_id         uuid,
  p_client_id          uuid default null,
  p_desconto_centavos  integer default 0
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_venda     uuid;
  v_soma      bigint;
  v_desconto  integer := coalesce(p_desconto_centavos, 0);
begin
  if not public.is_staff() then
    raise exception 'Apenas a equipe pode registrar vendas.' using errcode = '42501';
  end if;
  if p_request_id is null then
    raise exception 'Requisição inválida.' using errcode = '22023';
  end if;
  if p_forma_pagamento is null then
    raise exception 'Escolha a forma de pagamento.' using errcode = '22023';
  end if;

  select id into v_venda from public.product_sales where request_id = p_request_id;
  if v_venda is not null then
    return v_venda;
  end if;

  if p_client_id is not null and not exists (
    select 1 from public.profiles where id = p_client_id and role = 'client' and ativo
  ) then
    raise exception 'Cliente não encontrado ou inativo.' using errcode = 'P0002';
  end if;
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'Escolha ao menos um produto.' using errcode = '22023';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_itens) as i (product_id uuid, quantidade integer, valor_unitario_centavos integer)
    left join public.products p on p.id = i.product_id and p.ativo
    where p.id is null
       or i.quantidade is null or i.quantidade not between 1 and 99
       or coalesce(i.valor_unitario_centavos, 0) not between 0 and 10000000
  ) then
    raise exception 'Há produtos inválidos, inativos ou com quantidade/valor incorretos.' using errcode = '22023';
  end if;

  select sum(i.quantidade::bigint * coalesce(i.valor_unitario_centavos, p.preco_centavos)) into v_soma
  from jsonb_to_recordset(p_itens) as i (product_id uuid, quantidade integer, valor_unitario_centavos integer)
  join public.products p on p.id = i.product_id;

  if v_desconto < 0 or v_desconto >= v_soma then
    raise exception 'O total da venda precisa ser maior que zero.' using errcode = '22023';
  end if;
  if v_soma > 100000000 then
    raise exception 'Valor da venda inválido.' using errcode = '22023';
  end if;

  insert into public.product_sales (client_id, desconto_centavos, valor_total_centavos, forma_pagamento, registrado_por, request_id)
  values (p_client_id, v_desconto, (v_soma - v_desconto)::integer, p_forma_pagamento, public.app_profile_id(), p_request_id)
  on conflict (request_id) do nothing
  returning id into v_venda;
  if v_venda is null then  -- mesma requisição gravada ao mesmo tempo por outra conexão
    select id into v_venda from public.product_sales where request_id = p_request_id;
    return v_venda;
  end if;

  insert into public.product_sale_items (
    sale_id, product_id, descricao, categoria, quantidade, preco_tabela_centavos, valor_unitario_centavos
  )
  select v_venda, p.id, p.nome, p.categoria, i.quantidade, p.preco_centavos,
         coalesce(i.valor_unitario_centavos, p.preco_centavos)
  from jsonb_to_recordset(p_itens) as i (product_id uuid, quantidade integer, valor_unitario_centavos integer)
  join public.products p on p.id = i.product_id;

  return v_venda;
end;
$$;

-- -----------------------------------------------------------------------------
-- Caderneta (conta mensal)
-- -----------------------------------------------------------------------------

-- Lança itens para pagar depois. Equipe. NÃO é entrada de caixa. Devolve quantos itens foram lançados.
--   p_itens = '[{"product_id": "..." | "service_id": "...", "quantidade": 1, "valor_unitario_centavos": 4500}, ...]'
--             (valor ausente = preço de tabela)
--   p_barber_id: quem atendeu (serviço sem agendamento conta na cadeira dele).
--   p_appointment_id: atendimento em que o produto foi consumido (só produtos; o serviço do agendamento
--                     entra por finalizar_agendamento).
create or replace function public.lancar_caderneta(
  p_client_id       uuid,
  p_itens           jsonb,
  p_request_id      uuid,
  p_barber_id       uuid default null,
  p_appointment_id  uuid default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total integer;
begin
  if not public.is_staff() then
    raise exception 'Apenas a equipe pode lançar na caderneta.' using errcode = '42501';
  end if;
  if p_request_id is null then
    raise exception 'Requisição inválida.' using errcode = '22023';
  end if;

  -- Trava o cliente: serializa lançamentos e pagamentos da mesma caderneta
  perform 1 from public.profiles where id = p_client_id and role = 'client' and ativo for update;
  if not found then
    raise exception 'Cliente não encontrado ou inativo.' using errcode = 'P0002';
  end if;

  select count(*)::integer into v_total from public.tab_entries where request_id = p_request_id;
  if v_total > 0 then
    return v_total;
  end if;

  if p_barber_id is not null and not exists (
    select 1 from public.profiles where id = p_barber_id and role in ('barber', 'admin') and ativo
  ) then
    raise exception 'Barbeiro inválido.' using errcode = 'P0002';
  end if;
  if p_appointment_id is not null and not exists (
    select 1 from public.appointments where id = p_appointment_id and client_id = p_client_id
  ) then
    raise exception 'O atendimento informado não é deste cliente.' using errcode = '22023';
  end if;
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'Escolha ao menos um item.' using errcode = '22023';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_itens)
      as i (product_id uuid, service_id uuid, quantidade integer, valor_unitario_centavos integer)
    left join public.products p on p.id = i.product_id and p.ativo
    left join public.services s on s.id = i.service_id and s.ativo
    where (i.product_id is null) = (i.service_id is null)
       or (p.id is null and s.id is null)
       or (i.service_id is not null and p_appointment_id is not null)
       or i.quantidade is null or i.quantidade not between 1 and 99
  ) then
    raise exception 'Há itens inválidos, inativos ou com quantidade incorreta.' using errcode = '22023';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_itens)
      as i (product_id uuid, service_id uuid, quantidade integer, valor_unitario_centavos integer)
    left join public.products p on p.id = i.product_id
    left join public.services s on s.id = i.service_id
    where coalesce(i.valor_unitario_centavos, p.preco_centavos, s.preco_avulso_centavos) not between 1 and 10000000
  ) then
    raise exception 'Informe um valor maior que zero para lançar na caderneta.' using errcode = '22023';
  end if;

  insert into public.tab_entries (
    client_id, tipo, service_id, product_id, appointment_id, barber_id, descricao, quantidade,
    valor_unitario_centavos, valor_total_centavos, registrado_por, request_id
  )
  select p_client_id,
         case when s.id is not null then 'servico' else p.categoria::text end::public.tipo_item_caderneta,
         s.id, p.id, p_appointment_id, p_barber_id, coalesce(s.nome, p.nome), i.quantidade,
         v.unitario, i.quantidade * v.unitario, public.app_profile_id(), p_request_id
  from jsonb_to_recordset(p_itens)
    as i (product_id uuid, service_id uuid, quantidade integer, valor_unitario_centavos integer)
  left join public.products p on p.id = i.product_id
  left join public.services s on s.id = i.service_id
  cross join lateral (
    select coalesce(i.valor_unitario_centavos, p.preco_centavos, s.preco_avulso_centavos) as unitario
  ) v;
  get diagnostics v_total = row_count;

  return v_total;
end;
$$;

-- Recebe a caderneta (total, parcial ou com desconto). Equipe. Entra no caixa em p_data_pagamento (padrão: hoje).
-- Valor + desconto abatem os itens do mais antigo para o mais novo; não pode passar do saldo.
create or replace function public.receber_caderneta(
  p_client_id          uuid,
  p_valor_centavos     integer,
  p_forma_pagamento    public.forma_pagamento,
  p_request_id         uuid,
  p_desconto_centavos  integer default 0,
  p_data_pagamento     date default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_desconto   integer := coalesce(p_desconto_centavos, 0);
  v_data       date := coalesce(p_data_pagamento, public.hoje_sp());
  v_restante   bigint;
  v_saldo      bigint;
  v_parte      integer;
  v_item       record;
  v_pagamento  uuid;
begin
  if not public.is_staff() then
    raise exception 'Apenas a equipe pode receber a caderneta.' using errcode = '42501';
  end if;
  if p_request_id is null then
    raise exception 'Requisição inválida.' using errcode = '22023';
  end if;
  if p_forma_pagamento is null then
    raise exception 'Escolha a forma de pagamento.' using errcode = '22023';
  end if;
  if p_valor_centavos is null or p_valor_centavos <= 0 or v_desconto < 0 then
    raise exception 'Informe um valor recebido maior que zero.' using errcode = '22023';
  end if;
  if v_data > public.hoje_sp() then
    raise exception 'A data do pagamento não pode ser no futuro.' using errcode = '22023';
  end if;

  -- Cliente inativo também pode pagar o que deve
  perform 1 from public.profiles where id = p_client_id for update;
  if not found then
    raise exception 'Cliente não encontrado.' using errcode = 'P0002';
  end if;

  select id into v_pagamento from public.tab_payments where request_id = p_request_id;
  if v_pagamento is not null then
    return v_pagamento;
  end if;

  select coalesce(sum(valor_total_centavos - valor_abatido_centavos), 0) into v_saldo
  from public.tab_entries where client_id = p_client_id and status = 'em_aberto';

  v_restante := p_valor_centavos::bigint + v_desconto;
  if v_saldo = 0 then
    raise exception 'Este cliente não tem saldo em aberto na caderneta.' using errcode = 'P0001';
  end if;
  if v_restante > v_saldo then
    raise exception 'Valor recebido + desconto é maior que o saldo em aberto da caderneta.' using errcode = '22023';
  end if;

  insert into public.tab_payments (
    client_id, valor_pago_centavos, desconto_centavos, forma_pagamento, data_pagamento, recebido_por, request_id
  ) values (
    p_client_id, p_valor_centavos, v_desconto, p_forma_pagamento, v_data, public.app_profile_id(), p_request_id
  )
  returning id into v_pagamento;

  for v_item in
    select e.id, e.valor_total_centavos - e.valor_abatido_centavos as aberto
    from public.tab_entries e
    where e.client_id = p_client_id and e.status = 'em_aberto'
    order by e.data_hora, e.created_at, e.id
    for update
  loop
    exit when v_restante = 0;
    v_parte := least(v_restante, v_item.aberto)::integer;
    update public.tab_entries
       set valor_abatido_centavos = valor_abatido_centavos + v_parte,
           status = case when v_parte = v_item.aberto then 'quitado' else 'em_aberto' end::public.status_caderneta
     where id = v_item.id;
    v_restante := v_restante - v_parte;
  end loop;

  return v_pagamento;
end;
$$;

-- Apaga um lançamento feito por engano. Somente admin, e só enquanto nada dele foi pago.
create or replace function public.excluir_lancamento_caderneta(p_entry_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cliente  uuid;
  v_item     public.tab_entries%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Somente administradores excluem lançamentos da caderneta.' using errcode = '42501';
  end if;

  select client_id into v_cliente from public.tab_entries where id = p_entry_id;
  -- Mesma ordem de travas de receber_caderneta: cliente, depois o item
  perform 1 from public.profiles where id = v_cliente for update;
  select * into v_item from public.tab_entries where id = p_entry_id for update;
  if not found then
    raise exception 'Lançamento não encontrado (talvez já tenha sido excluído).' using errcode = 'P0002';
  end if;
  if v_item.valor_abatido_centavos > 0 then
    raise exception 'Este lançamento já foi pago (total ou parcialmente) e não pode ser excluído.' using errcode = 'P0001';
  end if;

  delete from public.tab_entries where id = p_entry_id;
end;
$$;

-- Clientes com saldo em aberto, do maior para o menor. Somente admin.
create or replace function public.caderneta_a_receber()
returns table (
  client_id       uuid,
  nome            text,
  telefone        text,
  saldo_centavos  bigint,
  itens           integer,
  desde           date
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Somente administradores veem o total a receber.' using errcode = '42501';
  end if;

  return query
  select p.id, p.nome_completo, p.telefone,
         sum(e.valor_total_centavos - e.valor_abatido_centavos)::bigint,
         count(*)::integer,
         (min(e.data_hora) at time zone 'America/Sao_Paulo')::date
  from public.tab_entries e
  join public.profiles p on p.id = e.client_id
  where e.status = 'em_aberto'
  group by p.id
  order by 4 desc, 2;
end;
$$;

-- Dias do mês com entrada no caixa (pontos do mini-calendário do financeiro). Somente admin.
create or replace function public.resumo_mes_caixa(p_ano integer, p_mes integer)
returns table (data date, entradas integer, total_centavos bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_ano is null or p_ano not between 2000 and 2100 or p_mes is null or p_mes not between 1 and 12 then
    raise exception 'Mês inválido.' using errcode = '22023';
  end if;

  return query
  select e.data, count(*)::integer, sum(e.valor_centavos)::bigint
  from public.caixa_extrato(
    make_date(p_ano, p_mes, 1), (make_date(p_ano, p_mes, 1) + interval '1 month')::date - 1
  ) e  -- caixa_extrato recusa quem não é admin
  group by e.data
  order by e.data;
end;
$$;

-- -----------------------------------------------------------------------------
-- Resumo do mês para o mini-calendário da agenda. Equipe.
--    Grade do serviço mais curto (mesma lógica de horarios_disponiveis), por dia:
--      'bloqueado' = nenhum horário de expediente sem bloqueio (feriado, folga total, sem expediente)
--      'lotado'    = há expediente, mas nenhum horário livre (ocupados ou já passados hoje)
--      'livre'     = ao menos um horário livre
--    Dias passados: ocupação pelos agendamentos não cancelados (sem a regra do "agora").
--    p_barber_id nulo = todos os barbeiros ativos.
-- -----------------------------------------------------------------------------
create or replace function public.resumo_mes_agenda(p_ano integer, p_mes integer, p_barber_id uuid default null)
returns table (data date, status text, horarios_livres integer, agendamentos integer, motivo text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_staff() then
    raise exception 'Apenas a equipe vê o resumo da agenda.' using errcode = '42501';
  end if;
  if p_ano is null or p_ano not between 2000 and 2100 or p_mes is null or p_mes not between 1 and 12 then
    raise exception 'Mês inválido.' using errcode = '22023';
  end if;

  return query
  with cfg as (
    select make_date(p_ano, p_mes, 1) as d0,
           (make_date(p_ano, p_mes, 1) + interval '1 month')::date - 1 as d1,
           make_interval(mins => coalesce((select min(s.duracao_minutos) from public.services s where s.ativo), 60)) as dur,
           public.hoje_sp() as hoje
  ),
  dias as (
    select (cfg.d0 + n) as dia from cfg, generate_series(0, cfg.d1 - cfg.d0) as n
  ),
  equipe as (
    select p.id from public.profiles p
    where p.role in ('barber', 'admin') and p.ativo
      and (p_barber_id is null or p.id = p_barber_id)
  ),
  turnos as (
    select h.barber_id, d.dia, t.ini, t.fim
    from dias d
    join public.barber_hours h on h.dia_semana = extract(dow from d.dia) and h.ativo
    join equipe q on q.id = h.barber_id
    cross join lateral (values
      (h.hora_abertura, coalesce(h.almoco_inicio, h.hora_fechamento)),
      (h.almoco_fim, h.hora_fechamento)
    ) as t (ini, fim)
    where t.ini is not null and t.fim > t.ini
  ),
  slots as (
    select tu.barber_id, tu.dia,
           ((tu.dia + tu.ini) at time zone 'America/Sao_Paulo') + cfg.dur * n as ini,
           ((tu.dia + tu.ini) at time zone 'America/Sao_Paulo') + cfg.dur * (n + 1) as fim
    from turnos tu
    cross join cfg
    cross join lateral generate_series(
      0, floor(extract(epoch from (tu.fim - tu.ini)) / extract(epoch from cfg.dur))::integer - 1
    ) as n
  ),
  avaliados as (
    select s.dia,
           exists (
             select 1 from public.schedule_blocks b
             where (b.barber_id is null or b.barber_id = s.barber_id)
               and tstzrange(b.inicio, b.fim, '[)') && tstzrange(s.ini, s.fim, '[)')
           ) as bloqueado,
           exists (
             select 1 from public.appointments a
             where a.barber_id = s.barber_id and a.status <> 'cancelado'
               and tstzrange(a.data_hora_inicio, a.data_hora_fim, '[)') && tstzrange(s.ini, s.fim, '[)')
           ) as ocupado,
           (s.dia >= cfg.hoje and s.ini < now()) as passou
    from slots s cross join cfg
  ),
  por_dia as (
    select av.dia,
           count(*) filter (where not av.bloqueado)::integer as abertos,
           count(*) filter (where not av.bloqueado and not av.ocupado and not av.passou)::integer as livres
    from avaliados av
    group by av.dia
  )
  select d.dia,
         case
           when coalesce(pd.abertos, 0) = 0 then 'bloqueado'
           when pd.livres > 0 then 'livre'
           else 'lotado'
         end,
         coalesce(pd.livres, 0),
         (select count(*)::integer from public.appointments a
          join equipe q on q.id = a.barber_id
          where a.status <> 'cancelado'
            and (a.data_hora_inicio at time zone 'America/Sao_Paulo')::date = d.dia),
         case when coalesce(pd.abertos, 0) = 0 then
           coalesce(
             (select b.motivo from public.schedule_blocks b
              where (b.barber_id is null or b.barber_id in (select q.id from equipe q))
                and b.inicio < ((d.dia + 1)::timestamp at time zone 'America/Sao_Paulo')
                and b.fim > (d.dia::timestamp at time zone 'America/Sao_Paulo')
              order by (b.barber_id is null) desc, b.inicio
              limit 1),
             'Sem expediente')
         end
  from dias d
  left join por_dia pd on pd.dia = d.dia
  order by d.dia;
end;
$$;

-- -----------------------------------------------------------------------------
-- Resumo do mês para o calendário do agendamento (cliente e equipe).
--    Mesma grade de horarios_disponiveis para o serviço escolhido (duração, expediente, almoço,
--    bloqueios/feriados, agendamentos em aberto e antecedência mínima de 30 min para o cliente):
--      'disponivel' = ao menos um horário livre
--      'lotado'     = há expediente sem bloqueio, mas nenhum horário livre (ocupados ou já passados hoje)
--      'bloqueado'  = sem expediente livre de bloqueio (feriado, folga, dia sem expediente),
--                     dia passado ou fora da janela de 365 dias
--    Devolve só (data, status): nada de outros clientes, contagens ou motivos de bloqueio.
--    p_barber_id nulo = sem preferência (qualquer barbeiro ativo).
-- -----------------------------------------------------------------------------
create or replace function public.resumo_mes_cliente(
  p_ano        integer,
  p_mes        integer,
  p_service_id uuid,
  p_barber_id  uuid default null
)
returns table (data date, status text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if public.app_profile_id() is null then
    raise exception 'Faça login para ver a agenda.' using errcode = '42501';
  end if;
  if p_ano is null or p_ano not between 2000 and 2100 or p_mes is null or p_mes not between 1 and 12 then
    raise exception 'Mês inválido.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.services s where s.id = p_service_id and s.ativo) then
    raise exception 'Serviço indisponível.' using errcode = '22023';
  end if;

  return query
  with cfg as (
    select make_date(p_ano, p_mes, 1) as d0,
           (make_date(p_ano, p_mes, 1) + interval '1 month')::date - 1 as d1,
           public.hoje_sp() as hoje,
           public.hoje_sp() + 365 as limite,
           (select make_interval(mins => s.duracao_minutos) from public.services s where s.id = p_service_id) as dur,
           now() + case when public.is_staff() then interval '0 minutes' else interval '30 minutes' end as minimo
  ),
  dias as (
    select (cfg.d0 + n) as dia from cfg, generate_series(0, cfg.d1 - cfg.d0) as n
  ),
  turnos as (
    select h.barber_id, d.dia, t.ini, t.fim
    from dias d
    cross join cfg
    join public.barber_hours h on h.dia_semana = extract(dow from d.dia) and h.ativo
    join public.profiles p on p.id = h.barber_id and p.role in ('barber', 'admin') and p.ativo
    cross join lateral (values
      (h.hora_abertura, coalesce(h.almoco_inicio, h.hora_fechamento)),
      (h.almoco_fim, h.hora_fechamento)
    ) as t (ini, fim)
    where (p_barber_id is null or h.barber_id = p_barber_id)
      and d.dia between cfg.hoje and cfg.limite
      and t.ini is not null and t.fim > t.ini
  ),
  slots as (
    select tu.barber_id, tu.dia,
           ((tu.dia + tu.ini) at time zone 'America/Sao_Paulo') + cfg.dur * n as ini
    from turnos tu
    cross join cfg
    cross join lateral generate_series(
      0, floor(extract(epoch from (tu.fim - tu.ini)) / extract(epoch from cfg.dur))::integer - 1
    ) as n
  ),
  abertos as (
    -- horários de expediente sem bloqueio/feriado
    select s.barber_id, s.dia, s.ini
    from slots s cross join cfg
    where not exists (
      select 1 from public.schedule_blocks b
      where (b.barber_id is null or b.barber_id = s.barber_id)
        and tstzrange(b.inicio, b.fim, '[)') && tstzrange(s.ini, s.ini + cfg.dur, '[)')
    )
  ),
  por_dia as (
    select ab.dia,
           bool_or(
             ab.ini >= cfg.minimo
             and not exists (
               select 1 from public.appointments a
               where a.barber_id = ab.barber_id
                 and a.status = 'agendado'
                 and tstzrange(a.data_hora_inicio, a.data_hora_fim, '[)') && tstzrange(ab.ini, ab.ini + cfg.dur, '[)')
             )
           ) as tem_livre
    from abertos ab cross join cfg
    group by ab.dia
  )
  select d.dia,
         case
           when pd.dia is null then 'bloqueado'
           when pd.tem_livre then 'disponivel'
           else 'lotado'
         end
  from dias d
  left join por_dia pd on pd.dia = d.dia
  order by d.dia;
end;
$$;

-- Expira pacotes vencidos todo dia às 00:05 (America/Sao_Paulo = 03:05 UTC), se o pg_cron estiver
-- habilitado (Supabase: Database → Extensions → pg_cron). Sem ele, o app já recusa crédito vencido.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('velho-barba-expirar-pacotes', '5 3 * * *', 'select public.expirar_pacotes_vencidos()');
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- Row Level Security
-- -----------------------------------------------------------------------------
alter table public.profiles               enable row level security;
alter table public.services               enable row level security;
alter table public.package_templates      enable row level security;
alter table public.package_template_items enable row level security;
alter table public.client_packages        enable row level security;
alter table public.client_package_credits enable row level security;
alter table public.appointments           enable row level security;
alter table public.package_usage_logs     enable row level security;
alter table public.barber_hours           enable row level security;
alter table public.schedule_blocks        enable row level security;
alter table public.products               enable row level security;
alter table public.product_sales          enable row level security;
alter table public.product_sale_items     enable row level security;
alter table public.tab_entries            enable row level security;
alter table public.tab_payments           enable row level security;

-- profiles ------------------------------------------------------------------
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (auth_user_id = (select auth.uid()) or (select public.is_staff()));

drop policy if exists profiles_insert on public.profiles;
create policy profiles_insert on public.profiles
  for insert to authenticated
  with check ((select public.is_admin()) or ((select public.is_staff()) and role = 'client'));

drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles
  for update to authenticated
  using (
    auth_user_id = (select auth.uid())
    or (select public.is_admin())
    or ((select public.is_staff()) and role = 'client')
  )
  with check (
    auth_user_id = (select auth.uid())
    or (select public.is_admin())
    or ((select public.is_staff()) and role = 'client')
  );

drop policy if exists profiles_delete on public.profiles;
create policy profiles_delete on public.profiles
  for delete to authenticated
  using ((select public.is_admin()));

-- services ------------------------------------------------------------------
drop policy if exists services_select on public.services;
create policy services_select on public.services
  for select to anon, authenticated
  using (ativo or (select public.is_staff()));

drop policy if exists services_admin_write on public.services;
create policy services_admin_write on public.services
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- package_templates ---------------------------------------------------------
drop policy if exists package_templates_select on public.package_templates;
create policy package_templates_select on public.package_templates
  for select to authenticated
  using (ativo or (select public.is_staff()));

drop policy if exists package_templates_staff_write on public.package_templates;
create policy package_templates_staff_write on public.package_templates
  for all to authenticated
  using ((select public.is_staff()))
  with check ((select public.is_staff()));

-- package_template_items ----------------------------------------------------
drop policy if exists package_template_items_select on public.package_template_items;
create policy package_template_items_select on public.package_template_items
  for select to authenticated
  using (
    (select public.is_staff())
    or exists (select 1 from public.package_templates t where t.id = template_id and t.ativo)
  );

drop policy if exists package_template_items_staff_write on public.package_template_items;
create policy package_template_items_staff_write on public.package_template_items
  for all to authenticated
  using ((select public.is_staff()))
  with check ((select public.is_staff()));

-- client_packages -----------------------------------------------------------
drop policy if exists client_packages_select on public.client_packages;
create policy client_packages_select on public.client_packages
  for select to authenticated
  using (client_id = (select public.app_profile_id()) or (select public.is_staff()));

-- Sem escrita direta (nem da equipe): venda/baixa/estorno/expiração só por RPC security definer,
-- que valida saldo e grava o histórico. Revisão de 12/12/2026 (Fase 4).
drop policy if exists client_packages_staff_insert on public.client_packages;
drop policy if exists client_packages_staff_update on public.client_packages;
drop policy if exists client_packages_admin_delete on public.client_packages;

-- client_package_credits ----------------------------------------------------
drop policy if exists client_package_credits_select on public.client_package_credits;
create policy client_package_credits_select on public.client_package_credits
  for select to authenticated
  using (
    (select public.is_staff())
    or exists (
      select 1 from public.client_packages p
      where p.id = client_package_id and p.client_id = (select public.app_profile_id())
    )
  );

-- Saldo só muda por RPC/trigger (security definer): ninguém edita créditos pela API.
drop policy if exists client_package_credits_staff_write on public.client_package_credits;

-- appointments --------------------------------------------------------------
-- Todos só leem; agendar/cancelar/concluir passa pelas RPCs agendar_horario, cancelar_agendamento
-- e finalizar_agendamento (inclusive para a equipe), que movimentam os créditos com segurança.
drop policy if exists appointments_select on public.appointments;
create policy appointments_select on public.appointments
  for select to authenticated
  using (client_id = (select public.app_profile_id()) or (select public.is_staff()));

drop policy if exists appointments_staff_insert on public.appointments;
drop policy if exists appointments_staff_update on public.appointments;
drop policy if exists appointments_admin_delete on public.appointments;

-- package_usage_logs (append-only) ------------------------------------------
drop policy if exists package_usage_logs_select on public.package_usage_logs;
create policy package_usage_logs_select on public.package_usage_logs
  for select to authenticated
  using (
    (select public.is_staff())
    or exists (
      select 1 from public.client_packages p
      where p.id = client_package_id and p.client_id = (select public.app_profile_id())
    )
  );

-- Sem escrita direta: logs nascem só por RPC (registrar_atendimento, estornar_lancamento,
-- vender_pacote) e pelo trigger de agendamentos, todos security definer.
drop policy if exists package_usage_logs_staff_insert on public.package_usage_logs;

-- barber_hours / schedule_blocks --------------------------------------------
-- Clientes não leem direto: a disponibilidade sai pela RPC horarios_disponiveis.
-- Barbeiro edita o próprio expediente/folgas; admin edita tudo (inclusive bloqueios gerais, barber_id nulo).
drop policy if exists barber_hours_select on public.barber_hours;
create policy barber_hours_select on public.barber_hours
  for select to authenticated
  using ((select public.is_staff()));

drop policy if exists barber_hours_write on public.barber_hours;
create policy barber_hours_write on public.barber_hours
  for all to authenticated
  using ((select public.is_admin()) or ((select public.is_staff()) and barber_id = (select public.app_profile_id())))
  with check ((select public.is_admin()) or ((select public.is_staff()) and barber_id = (select public.app_profile_id())));

drop policy if exists schedule_blocks_select on public.schedule_blocks;
create policy schedule_blocks_select on public.schedule_blocks
  for select to authenticated
  using ((select public.is_staff()));

drop policy if exists schedule_blocks_write on public.schedule_blocks;
create policy schedule_blocks_write on public.schedule_blocks
  for all to authenticated
  using ((select public.is_admin()) or ((select public.is_staff()) and barber_id = (select public.app_profile_id())))
  with check ((select public.is_admin()) or ((select public.is_staff()) and barber_id = (select public.app_profile_id())));

-- feriados_nacionais_carga: só a equipe lê; escrita só pelo script de carga
drop policy if exists feriados_nacionais_carga_select on public.feriados_nacionais_carga;
create policy feriados_nacionais_carga_select on public.feriados_nacionais_carga
  for select to authenticated
  using ((select public.is_staff()));

-- products / product_sales / caderneta ---------------------------------------
-- Catálogo: todo usuário logado lê os ativos (equipe lê todos); só o admin escreve.
drop policy if exists products_select on public.products;
create policy products_select on public.products
  for select to authenticated
  using (ativo or (select public.is_staff()));

drop policy if exists products_admin_write on public.products;
create policy products_admin_write on public.products
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- Faturamento: só admin. O barbeiro vende pela RPC, mas não consulta as vendas.
drop policy if exists product_sales_select on public.product_sales;
create policy product_sales_select on public.product_sales
  for select to authenticated
  using ((select public.is_admin()));

drop policy if exists product_sale_items_select on public.product_sale_items;
create policy product_sale_items_select on public.product_sale_items
  for select to authenticated
  using ((select public.is_admin()));

-- Caderneta: o cliente vê a própria; o admin, todas; o barbeiro, só os itens em aberto (para lançar e receber).
drop policy if exists tab_entries_select on public.tab_entries;
create policy tab_entries_select on public.tab_entries
  for select to authenticated
  using (
    client_id = (select public.app_profile_id())
    or (select public.is_admin())
    or (status = 'em_aberto' and (select public.is_staff()))
  );

drop policy if exists tab_payments_select on public.tab_payments;
create policy tab_payments_select on public.tab_payments
  for select to authenticated
  using (client_id = (select public.app_profile_id()) or (select public.is_admin()));

-- -----------------------------------------------------------------------------
-- Privilégios
-- Concedidos EXPLICITAMENTE: não dependemos dos default privileges do projeto
-- (sem eles, o RLS nem é avaliado e a API responde "permission denied").
-- O RLS acima decide QUAIS linhas cada usuário enxerga.
-- -----------------------------------------------------------------------------
grant usage on schema public to anon, authenticated, service_role;

grant select, insert, update, delete on table
  public.profiles, public.services, public.package_templates, public.package_template_items,
  public.barber_hours, public.schedule_blocks
to authenticated;
grant all on all tables in schema public to service_role;

-- Registro da carga de feriados: só leitura (equipe, pelo RLS); escrita só pelo script
revoke all on public.feriados_nacionais_carga from anon, authenticated;
grant select on public.feriados_nacionais_carga to authenticated;

-- Pacotes, créditos, agendamentos e histórico: somente leitura pela API (escrita só por RPC).
revoke insert, update, delete, truncate on public.client_packages, public.client_package_credits,
  public.appointments, public.package_usage_logs from authenticated;
grant select on table public.client_package_credits to authenticated;

-- Colunas sensíveis fora da API (privilégio por coluna: o RLS escolhe as LINHAS, isto as COLUNAS):
--   client_packages.valor_pago_centavos  → faturamento: só admin/dono, via painel_financeiro / valores_pacotes
--   appointments.valor_centavos, preco_tabela_centavos, valor_cobrado_centavos, forma_pagamento
--                                        → idem (caixa_extrato / caixa_resumo; valor dos avulsos em aberto
--                                          para a equipe por valores_agendamentos_abertos)
--   appointments.observacao              → nota interna da equipe, via observacoes_agendamentos
--   package_usage_logs.observacao        → nota interna (motivo de estorno), via historico_servicos
-- ATENÇÃO: coluna nova nessas tabelas precisa entrar na lista abaixo para ser legível pela API.
revoke select on public.client_packages, public.appointments, public.package_usage_logs from authenticated;
grant select (id, client_id, template_id, nome_pacote_snapshot, data_pagamento, data_vencimento,
              forma_pagamento, status, registrado_por, created_at)
  on public.client_packages to authenticated;
grant select (id, client_id, barber_id, service_id, client_package_id, data_hora_inicio, data_hora_fim,
              status, tipo, created_at, criado_por, status_alterado_por, status_alterado_em, na_caderneta,
              confirmed_at, reminder_sent_at)
  on public.appointments to authenticated;
grant select (id, client_package_id, service_id, barber_id, appointment_id, tipo_movimentacao,
              quantidade, data_hora, registrado_por, request_id, estorno_de)
  on public.package_usage_logs to authenticated;

revoke all on public.profiles, public.package_templates, public.package_template_items,
              public.client_packages, public.client_package_credits,
              public.appointments, public.package_usage_logs,
              public.barber_hours, public.schedule_blocks
  from anon;
revoke insert, update, delete on public.services from anon;
grant select on public.services to anon;

-- Funções: ninguém executa por padrão; liberamos só o necessário.
revoke execute on function
  public.app_profile_id(), public.app_role(), public.is_staff(), public.is_admin(),
  public.handle_new_user(), public.criar_profile_cliente(uuid, text, jsonb), public.garantir_meu_perfil(),
  public.consultar_convite(text), public.aceitar_convite(text),
  public.listar_barbeiros(),
  public.vender_pacote(uuid, integer, public.forma_pagamento, uuid, text, jsonb, integer, date, date, boolean, jsonb),
  public.salvar_modelo_pacote(uuid, text, text, integer, integer, jsonb),
  public.registrar_atendimento(uuid, uuid, uuid, text),
  public.estornar_lancamento(uuid, text),
  public.historico_servicos(uuid, integer),
  public.horarios_disponiveis(uuid, date, date, uuid),
  public.agendar_horario(uuid, timestamptz, uuid, text, uuid, text, integer),
  public.cancelar_agendamento(uuid),
  public.finalizar_agendamento(uuid, public.status_agendamento, integer, public.forma_pagamento, boolean),
  public.valores_agendamentos_abertos(uuid[]), public.remover_servico(uuid),
  public.painel_financeiro(date, date), public.valores_pacotes(uuid), public.observacoes_agendamentos(uuid[]),
  public.caixa_extrato(date, date), public.caixa_resumo(date, date), public.desempenho_cadeiras(date, date),
  public.resumo_mes_agenda(integer, integer, uuid), public.resumo_mes_cliente(integer, integer, uuid, uuid),
  public.expirar_pacotes_vencidos(), public.sincronizar_status_pacote(),
  public.appointments_validar(), public.appointments_movimentar_creditos(),
  public.vincular_agendamentos_ao_pacote(uuid), public.desbloquear_dia(uuid, date, uuid)
  from public, anon, authenticated;

-- anon também precisa: policies de services (leitura pública) chamam is_staff(). Retornam nulo/false sem login.
grant execute on function public.app_profile_id(), public.app_role(), public.is_staff(), public.is_admin()
  to anon, authenticated;
grant execute on function public.consultar_convite(text) to anon, authenticated;
grant execute on function public.aceitar_convite(text) to authenticated;
grant execute on function public.garantir_meu_perfil() to authenticated;
grant execute on function public.listar_barbeiros() to authenticated;
grant execute on function
  public.vender_pacote(uuid, integer, public.forma_pagamento, uuid, text, jsonb, integer, date, date, boolean, jsonb),
  public.salvar_modelo_pacote(uuid, text, text, integer, integer, jsonb),
  public.registrar_atendimento(uuid, uuid, uuid, text),
  public.estornar_lancamento(uuid, text),
  public.historico_servicos(uuid, integer),
  public.horarios_disponiveis(uuid, date, date, uuid),
  public.agendar_horario(uuid, timestamptz, uuid, text, uuid, text, integer),
  public.cancelar_agendamento(uuid),
  public.finalizar_agendamento(uuid, public.status_agendamento, integer, public.forma_pagamento, boolean),
  public.valores_agendamentos_abertos(uuid[]), public.remover_servico(uuid),
  public.painel_financeiro(date, date), public.valores_pacotes(uuid), public.observacoes_agendamentos(uuid[]),
  public.caixa_extrato(date, date), public.caixa_resumo(date, date), public.desempenho_cadeiras(date, date),
  public.resumo_mes_agenda(integer, integer, uuid), public.resumo_mes_cliente(integer, integer, uuid, uuid)
  to authenticated;
grant execute on function public.desbloquear_dia(uuid, date, uuid) to authenticated;
grant execute on function public.expirar_pacotes_vencidos() to service_role;

-- Produtos: escrita direta (RLS: só admin). Vendas e caderneta: leitura pela API, escrita só por RPC.
revoke all on public.products, public.product_sales, public.product_sale_items,
              public.tab_entries, public.tab_payments
  from anon, authenticated;
grant select, insert, update, delete on public.products to authenticated;
grant select on public.product_sales, public.product_sale_items, public.tab_entries, public.tab_payments to authenticated;
grant all on public.products, public.product_sales, public.product_sale_items,
             public.tab_entries, public.tab_payments to service_role;

revoke execute on function
  public.products_before_write(), public.remover_produto(uuid),
  public.vender_produtos(jsonb, public.forma_pagamento, uuid, uuid, integer),
  public.lancar_caderneta(uuid, jsonb, uuid, uuid, uuid),
  public.receber_caderneta(uuid, integer, public.forma_pagamento, uuid, integer, date),
  public.excluir_lancamento_caderneta(uuid), public.caderneta_a_receber(), public.resumo_mes_caixa(integer, integer),
  public.finalizar_agendamento(uuid, public.status_agendamento, integer, public.forma_pagamento, boolean),
  public.painel_financeiro(date, date)
  from public, anon, authenticated;
grant execute on function
  public.remover_produto(uuid),
  public.vender_produtos(jsonb, public.forma_pagamento, uuid, uuid, integer),
  public.lancar_caderneta(uuid, jsonb, uuid, uuid, uuid),
  public.receber_caderneta(uuid, integer, public.forma_pagamento, uuid, integer, date),
  public.excluir_lancamento_caderneta(uuid), public.caderneta_a_receber(), public.resumo_mes_caixa(integer, integer),
  public.finalizar_agendamento(uuid, public.status_agendamento, integer, public.forma_pagamento, boolean),
  public.painel_financeiro(date, date)
  to authenticated;

-- -----------------------------------------------------------------------------
-- Despesas (saídas do caixa) — 21/12/2026
--   Só o admin lê e escreve (RLS). Valor em centavos; data de calendário no fuso da barbearia.
-- -----------------------------------------------------------------------------

-- Tabela criada antes à mão com outro formato: pede para apagar (se vazia) em vez de seguir com tipos errados
do $$
declare
  v_errado text;
begin
  if to_regclass('public.expenses') is null then
    return;
  end if;
  select string_agg(format('%s (esperado %s)', e.coluna, e.tipo), ', ') into v_errado
  from (values
    ('id', 'uuid'), ('description', 'text'), ('category', 'text'), ('amount', 'integer'),
    ('expense_date', 'date'), ('payment_method', 'text'), ('barber_id', 'uuid'), ('notes', 'text'),
    ('created_at', 'timestamp with time zone')
  ) e (coluna, tipo)
  left join information_schema.columns c
    on c.table_schema = 'public' and c.table_name = 'expenses' and c.column_name = e.coluna
  where c.data_type is distinct from e.tipo;
  if v_errado is not null then
    raise exception 'A tabela public.expenses já existe com outro formato: %. Se estiver vazia, rode "drop table public.expenses;" e execute este script de novo.', v_errado;
  end if;
end $$;

create table if not exists public.expenses (
  id              uuid primary key default gen_random_uuid(),
  description     text not null,
  category        text not null,
  amount          integer not null,
  expense_date    date not null default public.hoje_sp(),
  payment_method  text not null,
  barber_id       uuid references public.profiles (id) on delete set null,
  notes           text,
  created_at      timestamptz not null default now()
);
comment on table public.expenses is 'Saídas do caixa (aluguel, insumos, pagamento de barbeiros...). Só o admin acessa.';
comment on column public.expenses.amount is 'Valor em centavos.';
comment on column public.expenses.barber_id is 'Barbeiro pago (categoria pagamento_barbeiros); opcional.';

-- Regras recriadas pelo nome: rodar de novo não duplica
alter table public.expenses drop constraint if exists expenses_description_ck;
alter table public.expenses add constraint expenses_description_ck
  check (char_length(btrim(description)) between 2 and 120);
alter table public.expenses drop constraint if exists expenses_category_ck;
alter table public.expenses add constraint expenses_category_ck
  check (category in ('aluguel', 'insumos', 'pagamento_barbeiros', 'contas_fixas', 'outros'));
alter table public.expenses drop constraint if exists expenses_amount_ck;
alter table public.expenses add constraint expenses_amount_ck check (amount > 0 and amount <= 10000000);
alter table public.expenses drop constraint if exists expenses_payment_method_ck;
alter table public.expenses add constraint expenses_payment_method_ck
  check (payment_method in ('pix', 'dinheiro', 'cartao'));
alter table public.expenses drop constraint if exists expenses_notes_ck;
alter table public.expenses add constraint expenses_notes_ck check (notes is null or char_length(notes) <= 500);

create index if not exists expenses_data_idx on public.expenses (expense_date);

alter table public.expenses enable row level security;

drop policy if exists expenses_admin on public.expenses;
create policy expenses_admin on public.expenses
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

revoke all on public.expenses from anon, authenticated;
grant select, insert, update, delete on public.expenses to authenticated;
grant all on public.expenses to service_role;

-- -----------------------------------------------------------------------------
-- Confirmação de agendamentos pelo WhatsApp — 22/12/2026
--   confirmation_token: chave do link público /confirmar/[token] (não legível pela API; só sai por RPC).
--   confirmed_at: o cliente confirmou pelo link. Não muda o status (continua 'agendado').
--   reminder_sent_at: lembrete já enviado (manual pelo painel ou automático pelo cron) — evita duplicar.
-- -----------------------------------------------------------------------------


-- Lembretes do turno: o painel lista todos os ativos da janela; o cron filtra os pendentes.
create index if not exists appointments_lembretes_idx on public.appointments (data_hora_inicio)
  where status = 'agendado';

-- Mudou horário ou barbeiro: a confirmação e o lembrete antigos não valem mais
create or replace function public.appointments_reiniciar_confirmacao()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.data_hora_inicio is distinct from old.data_hora_inicio or new.barber_id is distinct from old.barber_id then
    new.confirmed_at := null;
    new.reminder_sent_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists appointments_reiniciar_confirmacao on public.appointments;
create trigger appointments_reiniciar_confirmacao
  before update of data_hora_inicio, barber_id on public.appointments
  for each row execute function public.appointments_reiniciar_confirmacao();

-- Janela dos turnos (fuso America/Sao_Paulo):
--   'amanha_manha' (enviado à tarde): agendamentos de AMANHÃ que começam até 12:59
--   'hoje_tarde'   (enviado de manhã): agendamentos de HOJE a partir das 13:00 que ainda não começaram
-- Uso interno: o admin chama lembretes_turno; o cron (service_role) chama esta direto.
create or replace function public.lembretes_janela(p_turno text, p_agora timestamptz default now())
returns table (
  id                 uuid,
  data_hora_inicio   timestamptz,
  data_hora_fim      timestamptz,
  client_id          uuid,
  cliente_nome       text,
  telefone           text,
  servico            text,
  barber_id          uuid,
  barbeiro_nome      text,
  confirmation_token uuid,
  confirmed_at       timestamptz,
  reminder_sent_at   timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_hoje  date := (p_agora at time zone 'America/Sao_Paulo')::date;
  v_dia   date;
begin
  if p_turno = 'amanha_manha' then
    v_dia := v_hoje + 1;
  elsif p_turno = 'hoje_tarde' then
    v_dia := v_hoje;
  else
    raise exception 'Turno inválido.' using errcode = '22023';
  end if;

  return query
  select a.id, a.data_hora_inicio, a.data_hora_fim, a.client_id, c.nome_completo, c.telefone, s.nome,
         a.barber_id, b.nome_completo, a.confirmation_token, a.confirmed_at, a.reminder_sent_at
  from public.appointments a
  join public.profiles c on c.id = a.client_id
  join public.profiles b on b.id = a.barber_id
  join public.services s on s.id = a.service_id
  where a.status = 'agendado'
    and a.data_hora_inicio > p_agora
    -- janela do dia (usa o índice) + corte das 13:00 no horário local
    and a.data_hora_inicio >= (v_dia::timestamp at time zone 'America/Sao_Paulo')
    and a.data_hora_inicio < ((v_dia + 1)::timestamp at time zone 'America/Sao_Paulo')
    and case p_turno
          when 'amanha_manha' then (a.data_hora_inicio at time zone 'America/Sao_Paulo')::time < time '13:00'
          else (a.data_hora_inicio at time zone 'America/Sao_Paulo')::time >= time '13:00'
        end
  order by a.data_hora_inicio, b.nome_completo;
end;
$$;

-- Admin: lista do turno na tela Lembretes (inclui enviados e confirmados, para mostrar o status).
create or replace function public.lembretes_turno(p_turno text)
returns table (
  id                 uuid,
  data_hora_inicio   timestamptz,
  data_hora_fim      timestamptz,
  client_id          uuid,
  cliente_nome       text,
  telefone           text,
  servico            text,
  barber_id          uuid,
  barbeiro_nome      text,
  confirmation_token uuid,
  confirmed_at       timestamptz,
  reminder_sent_at   timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Somente o administrador envia lembretes.' using errcode = '42501';
  end if;
  return query select * from public.lembretes_janela(p_turno);
end;
$$;

-- Admin: "Enviar WhatsApp" no painel (o envio em si é manual, pelo celular da barbearia).
create or replace function public.marcar_lembrete_enviado(p_appointment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Somente o administrador envia lembretes.' using errcode = '42501';
  end if;
  update public.appointments set reminder_sent_at = now()
   where id = p_appointment_id and status = 'agendado';
  if not found then
    raise exception 'Agendamento não encontrado ou já finalizado.' using errcode = 'P0002';
  end if;
end;
$$;

-- Cron (service_role): reserva o envio ANTES de chamar a Meta — duas execuções cruzadas não mandam em dobro.
create or replace function public.reservar_lembrete(p_appointment_id uuid)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with r as (
    update public.appointments set reminder_sent_at = now()
     where id = p_appointment_id and status = 'agendado'
       and reminder_sent_at is null and confirmed_at is null
    returning 1
  )
  select exists (select 1 from r)
$$;

-- Cron (service_role): a Meta recusou o envio — volta a ficar pendente para a próxima execução.
create or replace function public.liberar_lembrete(p_appointment_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.appointments set reminder_sent_at = null where id = p_appointment_id and confirmed_at is null
$$;

-- Página pública /confirmar/[token] (sem login): só os dados daquele agendamento, primeiro nome do cliente.
create or replace function public.consultar_confirmacao(p_token uuid)
returns table (
  primeiro_nome     text,
  servico           text,
  barbeiro          text,
  data_hora_inicio  timestamptz,
  data_hora_fim     timestamptz,
  status            public.status_agendamento,
  confirmed_at      timestamptz,
  pode_cancelar     boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select split_part(c.nome_completo, ' ', 1), s.nome, split_part(b.nome_completo, ' ', 1),
         a.data_hora_inicio, a.data_hora_fim, a.status, a.confirmed_at,
         a.status = 'agendado' and a.data_hora_inicio - now() >= interval '2 hours'
  from public.appointments a
  join public.profiles c on c.id = a.client_id
  join public.profiles b on b.id = a.barber_id
  join public.services s on s.id = a.service_id
  where a.confirmation_token = p_token
$$;

-- Confirmar ou cancelar pelo link. Cancelar segue a regra do app: só até 2 horas antes (libera o crédito
-- do pacote pelo trigger appointments_movimentar_creditos).
create or replace function public.responder_confirmacao(p_token uuid, p_acao text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ag  public.appointments%rowtype;
begin
  if p_acao not in ('confirmar', 'cancelar') then
    raise exception 'Ação inválida.' using errcode = '22023';
  end if;

  select * into v_ag from public.appointments where confirmation_token = p_token for update;
  if not found then
    raise exception 'Link inválido.' using errcode = 'P0002';
  end if;
  if v_ag.status <> 'agendado' then
    raise exception 'Este agendamento já foi %.', case v_ag.status
      when 'concluido' then 'concluído'
      when 'cancelado' then 'cancelado'
      else 'encerrado' end
      using errcode = 'P0001';
  end if;
  if v_ag.data_hora_inicio <= now() then
    raise exception 'Este horário já passou.' using errcode = 'P0001';
  end if;

  if p_acao = 'confirmar' then
    update public.appointments set confirmed_at = coalesce(confirmed_at, now()) where id = v_ag.id;
  else
    if v_ag.data_hora_inicio - now() < interval '2 hours' then
      raise exception 'Cancelamentos pelo link só até 2 horas antes. Fale com a barbearia.' using errcode = 'P0001';
    end if;
    update public.appointments
       set status = 'cancelado', status_alterado_por = v_ag.client_id, status_alterado_em = now()
     where id = v_ag.id;
  end if;
end;
$$;

revoke execute on function
  public.appointments_reiniciar_confirmacao(),
  public.lembretes_janela(text, timestamptz), public.lembretes_turno(text), public.marcar_lembrete_enviado(uuid),
  public.reservar_lembrete(uuid), public.liberar_lembrete(uuid),
  public.consultar_confirmacao(uuid), public.responder_confirmacao(uuid, text)
  from public, anon, authenticated;
grant execute on function public.consultar_confirmacao(uuid), public.responder_confirmacao(uuid, text)
  to anon, authenticated;
grant execute on function public.lembretes_turno(text), public.marcar_lembrete_enviado(uuid) to authenticated;
grant execute on function
  public.lembretes_janela(text, timestamptz), public.reservar_lembrete(uuid), public.liberar_lembrete(uuid)
  to service_role;
