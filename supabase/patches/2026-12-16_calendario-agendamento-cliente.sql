-- =============================================================================
-- Patch 16/12/2026 — calendário mensal no agendamento do cliente
--   RPC resumo_mes_cliente(ano, mês, serviço, barbeiro?) → (data, status) por dia:
--   'disponivel' | 'lotado' | 'bloqueado', na grade do serviço escolhido.
-- Idempotente: pode ser executado mais de uma vez.
-- =============================================================================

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

revoke execute on function public.resumo_mes_cliente(integer, integer, uuid, uuid) from public, anon, authenticated;
grant execute on function public.resumo_mes_cliente(integer, integer, uuid, uuid) to authenticated;
