-- =============================================================================
-- Fase 4: painel do proprietário + revisão de RLS/privilégios
-- Rodar no SQL Editor do Supabase DEPOIS de 2026-12-12_agenda-online.sql
-- (idempotente: pode ser reexecutado).
--
--   1. appointments.valor_centavos: preço do avulso congelado no agendamento
--      (trigger appointments_validar) + backfill dos avulsos existentes.
--   2. RPCs: painel_financeiro (só admin), valores_pacotes (admin ou o próprio cliente),
--      observacoes_agendamentos (só equipe). Agenda pg_cron para expirar pacotes, se habilitado.
--   3. Endurecimento:
--      - client_packages, client_package_credits e appointments ficam SOMENTE LEITURA pela API
--        para todos (equipe inclusive). Toda escrita passa pelas RPCs security definer
--        (vender_pacote, registrar_atendimento, estornar_lancamento, agendar_horario,
--        cancelar_agendamento, finalizar_agendamento), que validam saldo e gravam histórico.
--      - Colunas fora da API: client_packages.valor_pago_centavos e appointments.valor_centavos
--        (barbeiro não soma faturamento), appointments.observacao e package_usage_logs.observacao
--        (notas internas que o cliente conseguia ler pela API).
-- =============================================================================

begin;

set local timezone to 'America/Sao_Paulo';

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
comment on column public.appointments.valor_centavos is
  'Preço do avulso no momento do agendamento (nulo em pacote). Leitura só pelo admin, via painel_financeiro.';

-- Faturamento do período (datas inclusivas). Somente admin.
--   pacotes: vendas com data_pagamento no período (inclui renovações e migrações da caderneta)
--   avulsos: agendamentos avulsos CONCLUÍDOS no período, pelo preço congelado
create or replace function public.painel_financeiro(p_inicio date, p_fim date)
returns table (
  receita_pacotes_centavos  bigint,
  pacotes_vendidos          integer,
  receita_avulsos_centavos  bigint,
  avulsos_concluidos        integer,
  pacotes_por_forma         jsonb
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
    select count(*)::integer as qtd, coalesce(sum(a.valor_centavos), 0)::bigint as total
    from public.appointments a
    where a.tipo = 'avulso'
      and a.status = 'concluido'
      and a.data_hora_inicio >= (p_inicio::timestamp at time zone 'America/Sao_Paulo')
      and a.data_hora_inicio <  ((p_fim + 1)::timestamp at time zone 'America/Sao_Paulo')
  )
  select coalesce((select sum(pac.total) from pac), 0)::bigint,
         coalesce((select sum(pac.qtd) from pac), 0)::integer,
         av.total,
         av.qtd,
         coalesce(
           (select jsonb_object_agg(pac.forma, jsonb_build_object('quantidade', pac.qtd, 'total_centavos', pac.total)) from pac),
           '{}'::jsonb
         )
  from av;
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

-- Expira pacotes vencidos todo dia às 00:05 (America/Sao_Paulo = 03:05 UTC), se o pg_cron estiver
-- habilitado (Supabase: Database → Extensions → pg_cron). Sem ele, o app já recusa crédito vencido.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('velho-barba-expirar-pacotes', '5 3 * * *', 'select public.expirar_pacotes_vencidos()');
  end if;
end $$;

-- Backfill: avulsos já existentes recebem o preço atual do serviço.
update public.appointments a
   set valor_centavos = s.preco_avulso_centavos
  from public.services s
 where s.id = a.service_id and a.tipo = 'avulso' and a.valor_centavos is null;

-- Trigger de validação passa a congelar o preço do avulso ----------------------
create or replace function public.appointments_validar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pacote           public.client_packages%rowtype;
  v_checar_barbeiro  boolean;
begin
  if tg_op = 'UPDATE' then
    if old.status <> 'agendado' and (
         new.status is distinct from old.status
      or new.data_hora_inicio is distinct from old.data_hora_inicio
      or new.data_hora_fim is distinct from old.data_hora_fim
      or new.barber_id is distinct from old.barber_id) then
      raise exception 'Agendamento já finalizado não pode ser alterado.' using errcode = 'P0001';
    end if;
    if new.client_id is distinct from old.client_id
       or new.service_id is distinct from old.service_id
       or new.client_package_id is distinct from old.client_package_id
       or new.tipo is distinct from old.tipo then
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

  if tg_op = 'INSERT' and new.tipo = 'pacote' then
    select * into v_pacote from public.client_packages where id = new.client_package_id;
    if not found or v_pacote.client_id <> new.client_id then
      raise exception 'O pacote informado não pertence a este cliente.' using errcode = '42501';
    end if;
    if v_pacote.status <> 'ativo' then
      raise exception 'Este pacote não está ativo.' using errcode = 'P0001';
    end if;
  end if;

  -- Avulso guarda o preço do dia (receita não muda se o preço do serviço mudar depois).
  if tg_op = 'INSERT' then
    if new.tipo = 'avulso' then
      if new.valor_centavos is null then
        select s.preco_avulso_centavos into new.valor_centavos from public.services s where s.id = new.service_id;
      end if;
    else
      new.valor_centavos := null;
    end if;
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

-- Escrita direta revogada ----------------------------------------------------------
drop policy if exists client_packages_staff_insert on public.client_packages;
drop policy if exists client_packages_staff_update on public.client_packages;
drop policy if exists client_packages_admin_delete on public.client_packages;
drop policy if exists client_package_credits_staff_write on public.client_package_credits;
drop policy if exists appointments_staff_insert on public.appointments;
drop policy if exists appointments_staff_update on public.appointments;
drop policy if exists appointments_admin_delete on public.appointments;

revoke insert, update, delete, truncate on public.client_packages, public.client_package_credits,
  public.appointments, public.package_usage_logs from authenticated;
grant select on table public.client_package_credits to authenticated;

-- Privilégio por coluna ------------------------------------------------------------
revoke select on public.client_packages, public.appointments, public.package_usage_logs from authenticated;
grant select (id, client_id, template_id, nome_pacote_snapshot, data_pagamento, data_vencimento,
              forma_pagamento, status, registrado_por, created_at)
  on public.client_packages to authenticated;
grant select (id, client_id, barber_id, service_id, client_package_id, data_hora_inicio, data_hora_fim,
              status, tipo, created_at, criado_por, status_alterado_por, status_alterado_em)
  on public.appointments to authenticated;
grant select (id, client_package_id, service_id, barber_id, appointment_id, tipo_movimentacao,
              quantidade, data_hora, registrado_por, request_id, estorno_de)
  on public.package_usage_logs to authenticated;
grant all on table public.client_packages, public.client_package_credits,
  public.appointments, public.package_usage_logs to service_role;

-- Funções novas ----------------------------------------------------------------------
revoke execute on function
  public.painel_financeiro(date, date), public.valores_pacotes(uuid), public.observacoes_agendamentos(uuid[])
  from public, anon, authenticated;
grant execute on function
  public.painel_financeiro(date, date), public.valores_pacotes(uuid), public.observacoes_agendamentos(uuid[])
  to authenticated;

commit;
