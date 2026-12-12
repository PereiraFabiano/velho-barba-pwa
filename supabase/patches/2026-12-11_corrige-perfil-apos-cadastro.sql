-- =============================================================================
-- CORREÇÃO: novo cliente cai em /login?erro=perfil depois do login
-- Rodar UMA vez no SQL Editor do Supabase (pode ser reexecutado sem efeito colateral).
--
-- Causa: o schema não concedia privilégios de TABELA ao role `authenticated`;
-- dependia dos "default privileges" que o Supabase aplicava a tabelas novas do
-- schema public. Sem eles, o trigger criava o perfil normalmente, mas a leitura
-- do próprio perfil após o login falhava com "permission denied for table
-- profiles" (o RLS nem chegava a ser avaliado).
--
-- O que este script faz:
--   1. Concede explicitamente os privilégios de tabela (o RLS continua decidindo QUAIS linhas).
--   2. Centraliza a criação do profile em criar_profile_cliente() e torna o trigger
--      handle_new_user resiliente (um erro aqui não bloqueia mais o cadastro).
--   3. Cria a RPC garantir_meu_perfil(): o app a chama no login se o profile não existir.
--   4. Cria profiles para usuários do Auth que ficaram sem perfil.
-- =============================================================================

begin;

-- 1. Privilégios de tabela ---------------------------------------------------
grant usage on schema public to anon, authenticated, service_role;

grant select, insert, update, delete on table
  public.profiles,
  public.services,
  public.package_templates,
  public.package_template_items,
  public.client_packages,
  public.client_package_credits,
  public.appointments
to authenticated;

-- Histórico é append-only
grant select, insert on table public.package_usage_logs to authenticated;
revoke update, delete, truncate on table public.package_usage_logs from authenticated;

-- Visitante (sem login) só lê o catálogo de serviços
grant select on table public.services to anon;

grant all on all tables in schema public to service_role;

-- 2. Criação do profile centralizada -----------------------------------------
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

-- 3. Autocorreção chamada pelo app no login ----------------------------------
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

revoke execute on function public.criar_profile_cliente(uuid, text, jsonb) from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.garantir_meu_perfil() from public, anon;
grant execute on function public.garantir_meu_perfil() to authenticated;

-- 4. Backfill: usuários do Auth que ficaram sem profile ----------------------
select public.criar_profile_cliente(u.id, u.email, u.raw_user_meta_data)
from auth.users u
where not exists (select 1 from public.profiles p where p.auth_user_id = u.id);

commit;

-- Conferência (deve mostrar: trigger_ok = true, authenticated_le_profiles = true, usuarios_sem_profile = 0)
select
  exists (select 1 from pg_trigger where tgname = 'on_auth_user_created' and not tgisinternal) as trigger_ok,
  has_table_privilege('authenticated', 'public.profiles', 'select')                          as authenticated_le_profiles,
  (select count(*) from auth.users u
    where not exists (select 1 from public.profiles p where p.auth_user_id = u.id))          as usuarios_sem_profile,
  (select count(*) from public.profiles p
    join auth.users u on u.id = p.auth_user_id where not p.ativo)                            as profiles_inativos;
