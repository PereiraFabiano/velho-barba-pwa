-- =============================================================================
-- Patch 16/12/2026 — serviços, cobrança do avulso, caixa, desempenho por cadeira e mini-calendário
--   * appointments: preco_tabela_centavos, valor_cobrado_centavos, forma_pagamento (+ CHECK e backfill;
--     fora do GRANT de colunas — só admin lê, via RPCs)
--   * appointments_validar: congela preço de tabela + valor combinado do avulso; limpa cobrança fora da conclusão
--   * agendar_horario (+p_valor_centavos, só equipe) e finalizar_agendamento (+valor cobrado e forma de pagamento)
--   * vender_pacote: ignora itens de serviço inativo ao vender por modelo
--   * painel_financeiro: receita de avulsos pelo valor cobrado
--   * RPCs novas: valores_agendamentos_abertos, remover_servico, caixa_extrato, caixa_resumo,
--     desempenho_cadeiras, resumo_mes_agenda
-- Recriado a partir de supabase/schema.sql (a fonte da verdade). Idempotente: pode rodar mais de uma vez.
-- Pré-requisito: patches até 2026-12-13 aplicados.
-- =============================================================================

-- 1. Colunas de cobrança do avulso -------------------------------------------------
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

-- 2. Venda de pacote: só serviços ativos do modelo ------------------------------------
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

-- 3. Trigger de validação dos agendamentos (função; o trigger já existe) -------------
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

-- 4. Agendar com valor combinado (equipe) ---------------------------------------------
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

-- 5. Concluir avulso com valor cobrado e forma de pagamento ---------------------------
drop function if exists public.finalizar_agendamento(uuid, public.status_agendamento);

create or replace function public.finalizar_agendamento(
  p_appointment_id          uuid,
  p_status                  public.status_agendamento,
  p_valor_cobrado_centavos  integer default null,
  p_forma_pagamento         public.forma_pagamento default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ag     public.appointments%rowtype;
  v_valor  integer;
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

  if p_status = 'concluido' and v_ag.tipo = 'avulso' then
    -- Sem valor informado: cobra o valor combinado no agendamento
    v_valor := coalesce(p_valor_cobrado_centavos, v_ag.valor_centavos, v_ag.preco_tabela_centavos, 0);
    if v_valor < 0 or v_valor > 10000000 then
      raise exception 'Valor cobrado inválido.' using errcode = '22023';
    end if;
    update public.appointments
       set status = p_status, status_alterado_por = public.app_profile_id(), status_alterado_em = now(),
           valor_cobrado_centavos = v_valor, forma_pagamento = p_forma_pagamento
     where id = p_appointment_id;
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

-- 6. Painel financeiro pelo valor cobrado ---------------------------------------------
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
    select count(*)::integer as qtd,
           coalesce(sum(coalesce(a.valor_cobrado_centavos, a.valor_centavos)), 0)::bigint as total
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

-- 7. RPCs novas -------------------------------------------------------------------------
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
     or exists (select 1 from public.package_usage_logs where service_id = p_service_id) then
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
--             + pacotes PAGOS no período (valor_pago_centavos, pela data_pagamento).
--    Atendimento que consome crédito de pacote NÃO é entrada (o dinheiro entrou na venda do pacote).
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

-- 8. Permissões --------------------------------------------------------------------------
-- As colunas novas de appointments ficam FORA do grant select por coluna (nada a fazer: sem grant, sem leitura).
revoke execute on function
  public.vender_pacote(uuid, integer, public.forma_pagamento, uuid, text, jsonb, integer, date, date, boolean, jsonb),
  public.agendar_horario(uuid, timestamptz, uuid, text, uuid, text, integer),
  public.finalizar_agendamento(uuid, public.status_agendamento, integer, public.forma_pagamento),
  public.painel_financeiro(date, date),
  public.valores_agendamentos_abertos(uuid[]), public.remover_servico(uuid),
  public.caixa_extrato(date, date), public.caixa_resumo(date, date), public.desempenho_cadeiras(date, date),
  public.resumo_mes_agenda(integer, integer, uuid),
  public.appointments_validar()
  from public, anon, authenticated;

grant execute on function
  public.vender_pacote(uuid, integer, public.forma_pagamento, uuid, text, jsonb, integer, date, date, boolean, jsonb),
  public.agendar_horario(uuid, timestamptz, uuid, text, uuid, text, integer),
  public.finalizar_agendamento(uuid, public.status_agendamento, integer, public.forma_pagamento),
  public.painel_financeiro(date, date),
  public.valores_agendamentos_abertos(uuid[]), public.remover_servico(uuid),
  public.caixa_extrato(date, date), public.caixa_resumo(date, date), public.desempenho_cadeiras(date, date),
  public.resumo_mes_agenda(integer, integer, uuid)
  to authenticated;
