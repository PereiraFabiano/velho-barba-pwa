-- =============================================================================
-- Patch 22/12/2026 — confirmação de agendamentos pelo WhatsApp
--   appointments: confirmation_token (link público /confirmar/[token]), confirmed_at, reminder_sent_at.
--   RPCs: consultar/responder_confirmacao (sem login), lembretes_turno e marcar_lembrete_enviado (admin),
--   lembretes_janela, reservar/liberar_lembrete (cron, service_role).
-- Idempotente: pode ser executado mais de uma vez. Rodar DEPOIS do patch de 21/12.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- Confirmação de agendamentos pelo WhatsApp — 22/12/2026
--   confirmation_token: chave do link público /confirmar/[token] (não legível pela API; só sai por RPC).
--   confirmed_at: o cliente confirmou pelo link. Não muda o status (continua 'agendado').
--   reminder_sent_at: lembrete já enviado (manual pelo painel ou automático pelo cron) — evita duplicar.
-- -----------------------------------------------------------------------------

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

-- Leitura pela API: confirmed_at e reminder_sent_at entram na lista por coluna; o token NÃO.
grant select (id, client_id, barber_id, service_id, client_package_id, data_hora_inicio, data_hora_fim,
              status, tipo, created_at, criado_por, status_alterado_por, status_alterado_em, na_caderneta,
              confirmed_at, reminder_sent_at)
  on public.appointments to authenticated;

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

commit;

notify pgrst, 'reload schema';
