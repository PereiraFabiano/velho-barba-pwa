-- =============================================================================
-- Construtor de pacotes, baixa rápida, estorno e migração das cadernetas
-- Rodar UMA vez no SQL Editor do Supabase (idempotente: pode ser reexecutado).
--
--   1. package_usage_logs: colunas request_id (idempotência da baixa rápida) e
--      estorno_de (um estorno por lançamento); escrita direta pela API revogada
--      (logs só nascem por RPC/trigger).
--   2. vender_pacote: data de vencimento explícita, "sem prazo" e saldo já usado
--      na caderneta (registrado como migracao_inicial).
--   3. Novas RPCs: salvar_modelo_pacote, registrar_atendimento, estornar_lancamento,
--      historico_servicos.
-- =============================================================================

begin;

set local timezone to 'America/Sao_Paulo';

-- 1. Histórico ----------------------------------------------------------------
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

drop policy if exists package_usage_logs_staff_insert on public.package_usage_logs;
revoke insert, update, delete, truncate on public.package_usage_logs from authenticated;


-- 2. Funções -------------------------------------------------------------------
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
-- Histórico de serviços do cliente (lançamentos de pacote + avulsos concluídos).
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
  ) h
  order by h.data_hora desc
  limit least(greatest(coalesce(p_limite, 100), 1), 500)
$$;

-- 3. Privilégios das funções ---------------------------------------------------
revoke execute on function
  public.vender_pacote(uuid, integer, public.forma_pagamento, uuid, text, jsonb, integer, date, date, boolean, jsonb),
  public.salvar_modelo_pacote(uuid, text, text, integer, integer, jsonb),
  public.registrar_atendimento(uuid, uuid, uuid, text),
  public.estornar_lancamento(uuid, text),
  public.historico_servicos(uuid, integer)
  from public, anon;

grant execute on function
  public.vender_pacote(uuid, integer, public.forma_pagamento, uuid, text, jsonb, integer, date, date, boolean, jsonb),
  public.salvar_modelo_pacote(uuid, text, text, integer, integer, jsonb),
  public.registrar_atendimento(uuid, uuid, uuid, text),
  public.estornar_lancamento(uuid, text),
  public.historico_servicos(uuid, integer)
  to authenticated;

commit;
