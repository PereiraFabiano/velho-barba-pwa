-- =============================================================================
-- Agenda online (Fase 3): expediente, folgas, horários livres e agendamento
-- Rodar no SQL Editor do Supabase DEPOIS de 2026-12-12_pacotes-creditos-migracao.sql
-- (idempotente: pode ser reexecutado).
--
--   1. Tabelas barber_hours (expediente semanal com almoço) e schedule_blocks
--      (folgas/feriados por barbeiro ou da barbearia inteira), com RLS e GRANTs.
--   2. appointments: colunas criado_por, status_alterado_por, status_alterado_em.
--   3. listar_barbeiros passa a devolver "atende" (tem expediente cadastrado).
--   4. Novas RPCs: horarios_disponiveis, agendar_horario, cancelar_agendamento,
--      finalizar_agendamento. A reserva/consumo/liberação de créditos continua
--      nos triggers de appointments (inalterados).
--   5. Expediente padrão (ter a sáb, 09:00–19:00, almoço 12:00–13:00) para quem
--      da equipe ainda não tem nenhum — ajuste em /admin/agenda/expediente.
-- =============================================================================

begin;

set local timezone to 'America/Sao_Paulo';

-- -----------------------------------------------------------------------------
-- Agenda (Fase 3): expediente, bloqueios, horários livres e RPCs de agendamento
-- Regras fixas (espelhadas em src/lib/agenda.ts):
--   * cliente agenda com no mínimo 30 min de antecedência; equipe, a partir de agora
--   * horizonte de 60 dias
--   * cliente pode ter no máximo 3 agendamentos futuros em aberto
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
           least(p_data_fim, public.hoje_sp() + 60) as d1,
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
create or replace function public.agendar_horario(
  p_service_id  uuid,
  p_inicio      timestamptz,
  p_barber_id   uuid default null,
  p_modo        text default 'auto',
  p_client_id   uuid default null,
  p_observacao  text default null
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
        where a.client_id = v_cliente and a.status = 'agendado' and a.data_hora_inicio > now()) >= 3 then
      raise exception 'Você já tem 3 horários marcados. Cancele um deles ou fale com a barbearia.' using errcode = 'P0001';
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

    if v_pacote is null and p_modo = 'pacote' then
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
    -- Os triggers validam o pacote e reservam 1 crédito (quantidade_reservada + 1)
    insert into public.appointments (
      client_id, barber_id, service_id, client_package_id, data_hora_inicio, data_hora_fim,
      tipo, observacao, criado_por
    ) values (
      v_cliente, v_barbeiro, p_service_id, v_pacote, p_inicio, v_fim,
      case when v_pacote is null then 'avulso'::public.tipo_agendamento else 'pacote'::public.tipo_agendamento end,
      case when v_staff then nullif(left(btrim(p_observacao), 300), '') end,
      v_eu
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
create or replace function public.finalizar_agendamento(
  p_appointment_id  uuid,
  p_status          public.status_agendamento
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ag  public.appointments%rowtype;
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

  update public.appointments
     set status = p_status, status_alterado_por = public.app_profile_id(), status_alterado_em = now()
   where id = p_appointment_id;
end;
$$;


alter table public.barber_hours    enable row level security;
alter table public.schedule_blocks enable row level security;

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

-- Privilégios ------------------------------------------------------------------
grant select, insert, update, delete on table public.barber_hours, public.schedule_blocks to authenticated;
grant all on table public.barber_hours, public.schedule_blocks to service_role;
revoke all on table public.barber_hours, public.schedule_blocks from anon;

revoke execute on function
  public.listar_barbeiros(),
  public.horarios_disponiveis(uuid, date, date, uuid),
  public.agendar_horario(uuid, timestamptz, uuid, text, uuid, text),
  public.cancelar_agendamento(uuid),
  public.finalizar_agendamento(uuid, public.status_agendamento)
  from public, anon, authenticated;
grant execute on function
  public.listar_barbeiros(),
  public.horarios_disponiveis(uuid, date, date, uuid),
  public.agendar_horario(uuid, timestamptz, uuid, text, uuid, text),
  public.cancelar_agendamento(uuid),
  public.finalizar_agendamento(uuid, public.status_agendamento)
  to authenticated;

-- 5. Expediente padrão para a equipe sem nenhum horário cadastrado -------------
insert into public.barber_hours (barber_id, dia_semana, hora_abertura, hora_fechamento, almoco_inicio, almoco_fim, ativo)
select p.id, d.dia, time '09:00', time '19:00', time '12:00', time '13:00', d.dia between 2 and 6
from public.profiles p
cross join generate_series(0, 6) as d (dia)
where p.role in ('barber', 'admin') and p.ativo
  and not exists (select 1 from public.barber_hours h where h.barber_id = p.id)
on conflict (barber_id, dia_semana) do nothing;

commit;
