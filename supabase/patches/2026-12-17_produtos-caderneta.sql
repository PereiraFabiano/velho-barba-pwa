-- =============================================================================
-- Patch 17/12/2026 — produtos/bebidas e caderneta de consumo mensal
--   Tabelas products, product_sales, product_sale_items, tab_entries, tab_payments (RLS + GRANTs)
--   appointments.na_caderneta; finalizar_agendamento(..., p_na_caderneta)
--   RPCs: remover_produto, vender_produtos, lancar_caderneta, receber_caderneta,
--         excluir_lancamento_caderneta, caderneta_a_receber, resumo_mes_caixa
--   Caixa, painel e cadeiras: vendas de produtos e cadernetas recebidas entram no caixa;
--   consumo na caderneta não entra (mas o serviço conta na cadeira).
-- Idempotente: pode ser executado mais de uma vez. Rodar DEPOIS dos patches de 16/12 e ANTES do deploy.
-- =============================================================================

begin;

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

-- -----------------------------------------------------------------------------
-- Funções existentes alteradas
-- -----------------------------------------------------------------------------
-- Conta com caderneta ou compras também tem histórico: não é descartada ao aceitar convite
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


-- + serviços lançados direto na caderneta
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


-- + p_na_caderneta: conclui o avulso e lança o valor na caderneta (pagar depois)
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


-- + produtos e cadernetas recebidas; avulso na caderneta fica de fora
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


-- Serviço com lançamento na caderneta também é só desativado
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


-- Caixa (regime de caixa): + vendas de produtos e cadernetas recebidas; consumo na caderneta não é entrada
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


-- + serviços lançados direto na caderneta com profissional informado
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
-- RLS e privilégios
-- -----------------------------------------------------------------------------
alter table public.products           enable row level security;
alter table public.product_sales      enable row level security;
alter table public.product_sale_items enable row level security;
alter table public.tab_entries        enable row level security;
alter table public.tab_payments       enable row level security;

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

-- Produtos: escrita direta (RLS: só admin). Vendas e caderneta: leitura pela API, escrita só por RPC.
revoke all on public.products, public.product_sales, public.product_sale_items,
              public.tab_entries, public.tab_payments
  from anon, authenticated;
grant select, insert, update, delete on public.products to authenticated;
grant select on public.product_sales, public.product_sale_items, public.tab_entries, public.tab_payments to authenticated;
grant all on public.products, public.product_sales, public.product_sale_items,
             public.tab_entries, public.tab_payments to service_role;
grant select (na_caderneta) on public.appointments to authenticated;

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

commit;

-- A API (PostgREST) relê as tabelas e funções novas na hora
notify pgrst, 'reload schema';
