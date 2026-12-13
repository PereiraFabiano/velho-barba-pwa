-- =============================================================================
-- Ajustes operacionais: agenda para o ano todo, reservas sem crédito com abatimento
-- automático na renovação e feriados nacionais pré-bloqueados.
-- Rodar no SQL Editor do Supabase DEPOIS de 2026-12-12_painel-rls-revisao.sql
-- (idempotente: pode ser reexecutado).
--
--   1. horarios_disponiveis: horizonte de 60 → 365 dias.
--   2. agendar_horario: limite de agendamentos futuros do cliente 3 → 60; cliente sem crédito válido
--      para a data (sem pacote, sem saldo ou depois do vencimento) agenda como AVULSO em vez de ser barrado.
--   3. vender_pacote: depois de criar os créditos, vincula ao pacote novo os agendamentos futuros
--      AVULSOS do cliente (mais próximos primeiro) que caibam no saldo e na validade, reservando o crédito.
--      appointments_validar / appointments_movimentar_creditos aceitam essa única transição (avulso → pacote).
--   4. Feriados nacionais 2026–2028 em schedule_blocks (barbearia inteira). A carga é registrada em
--      feriados_nacionais_carga: reexecutar não duplica nem recria feriado que a equipe desbloqueou.
--      RPC desbloquear_dia: libera o dia inteiro (admin) ou só a agenda de um barbeiro.
-- =============================================================================

begin;

set local timezone to 'America/Sao_Paulo';

-- -----------------------------------------------------------------------------
-- 1. Horários livres: horizonte de 365 dias
-- -----------------------------------------------------------------------------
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

-- -----------------------------------------------------------------------------
-- 2. Agendar: até 60 horários futuros; cliente sem crédito válido agenda como avulso
-- -----------------------------------------------------------------------------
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

-- -----------------------------------------------------------------------------
-- 3. Abatimento automático na renovação
-- -----------------------------------------------------------------------------

-- Integridade: além do INSERT, aceita uma única troca de pacote — vincular um agendamento
-- AVULSO ainda em aberto a um pacote do próprio cliente (feito só por vender_pacote).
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

  -- Avulso guarda o preço do dia (receita não muda se o preço do serviço mudar depois).
  if tg_op = 'INSERT' then
    if new.tipo = 'avulso' then
      if new.valor_centavos is null then
        select s.preco_avulso_centavos into new.valor_centavos from public.services s where s.id = new.service_id;
      end if;
    else
      new.valor_centavos := null;
    end if;
  elsif v_vinculando then
    new.valor_centavos := null;  -- deixou de ser avulso: não entra na receita de avulsos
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
-- 4. Feriados nacionais pré-bloqueados + desbloqueio rápido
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

drop policy if exists feriados_nacionais_carga_select on public.feriados_nacionais_carga;
create policy feriados_nacionais_carga_select on public.feriados_nacionais_carga
  for select to authenticated
  using ((select public.is_staff()));

revoke all on public.feriados_nacionais_carga from anon, authenticated;
grant select on public.feriados_nacionais_carga to authenticated;
grant all on public.feriados_nacionais_carga to service_role;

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
-- Privilégios das funções novas/alteradas
-- -----------------------------------------------------------------------------
revoke execute on function
  public.vincular_agendamentos_ao_pacote(uuid),
  public.desbloquear_dia(uuid, date, uuid)
  from public, anon, authenticated;
grant execute on function public.desbloquear_dia(uuid, date, uuid) to authenticated;

commit;
