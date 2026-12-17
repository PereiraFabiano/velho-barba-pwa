-- =============================================================================
-- Velho Barba — dados de DESENVOLVIMENTO (100% fictícios)
-- Rodar DEPOIS de supabase/schema.sql. Pode ser reexecutado (on conflict do nothing).
--
-- Logins de teste (senha de todos: Teste@123):
--   admin+barbeiro  rafael.admin@example.com
--   barbeiro        diego.barbeiro@example.com
--   cliente         lucas.cliente@example.com
--   cliente         marcos.cliente@example.com
-- Convites (clientes migrados da caderneta, ainda sem conta):
--   /convite/convite-teste-joao-0001
--   /convite/convite-teste-pedro-0002
--   /convite/convite-teste-carlos-0003
-- =============================================================================

set timezone to 'America/Sao_Paulo';

-- -----------------------------------------------------------------------------
-- Usuários do Auth (o trigger handle_new_user cria os profiles como 'client')
-- -----------------------------------------------------------------------------
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, email_change, email_change_token_new, recovery_token
)
select
  '00000000-0000-0000-0000-000000000000',
  u.id, 'authenticated', 'authenticated', u.email,
  extensions.crypt('Teste@123', extensions.gen_salt('bf')),
  now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  jsonb_build_object('nome_completo', u.nome, 'telefone', u.telefone),
  now(), now(), '', '', '', ''
from (values
  ('00000000-0000-4000-8000-000000000001'::uuid, 'rafael.admin@example.com',   'Rafael Moreira (Teste)', '11900000001'),
  ('00000000-0000-4000-8000-000000000002'::uuid, 'diego.barbeiro@example.com', 'Diego Almeida (Teste)',  '11900000002'),
  ('00000000-0000-4000-8000-000000000101'::uuid, 'lucas.cliente@example.com',  'Lucas Andrade (Teste)',  '11900000101'),
  ('00000000-0000-4000-8000-000000000102'::uuid, 'marcos.cliente@example.com', 'Marcos Vieira (Teste)',  '11900000102')
) as u (id, email, nome, telefone)
on conflict (id) do nothing;

insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select
  gen_random_uuid(), u.id, u.id::text,
  jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
  'email', now(), now(), now()
from auth.users u
where u.id in (
  '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002',
  '00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000102'
)
on conflict do nothing;

-- Promove a equipe (seed roda como postgres, então o guard de roles não bloqueia)
update public.profiles set role = 'admin'
 where auth_user_id = '00000000-0000-4000-8000-000000000001';
update public.profiles set role = 'barber'
 where auth_user_id = '00000000-0000-4000-8000-000000000002';

-- -----------------------------------------------------------------------------
-- Clientes pré-cadastrados (vindos da caderneta, sem conta ainda)
-- -----------------------------------------------------------------------------
insert into public.profiles (id, nome_completo, telefone, email, role, invite_token)
values
  ('10000000-0000-4000-8000-000000000201', 'João Batista Teixeira (Teste)', '(11) 90000-0201', null, 'client', 'convite-teste-joao-0001'),
  ('10000000-0000-4000-8000-000000000202', 'Pedro Henrique Lima (Teste)',   '(11) 90000-0202', null, 'client', 'convite-teste-pedro-0002'),
  ('10000000-0000-4000-8000-000000000203', 'Carlos Eduardo Souza (Teste)',  '(11) 90000-0203', 'carlos.cliente@example.com', 'client', 'convite-teste-carlos-0003')
on conflict (id) do nothing;

-- -----------------------------------------------------------------------------
-- Serviços (60 min)
-- -----------------------------------------------------------------------------
insert into public.services (id, nome, duracao_minutos, preco_avulso_centavos)
values
  ('20000000-0000-4000-8000-000000000001', 'Cabelo',          60, 4500),
  ('20000000-0000-4000-8000-000000000002', 'Barba',           60, 3500),
  ('20000000-0000-4000-8000-000000000003', 'Cabelo e Barba',  60, 7000)
on conflict (id) do nothing;

-- -----------------------------------------------------------------------------
-- Produtos e bebidas
-- -----------------------------------------------------------------------------
insert into public.products (id, nome, categoria, preco_centavos)
values
  ('80000000-0000-4000-8000-000000000001', 'Pasta para cabelo', 'produto', 4500),
  ('80000000-0000-4000-8000-000000000002', 'Shampoo',           'produto', 3800),
  ('80000000-0000-4000-8000-000000000003', 'Condicionador',     'produto', 3800),
  ('80000000-0000-4000-8000-000000000004', 'Creme',             'produto', 3500),
  ('80000000-0000-4000-8000-000000000005', 'Cerveja',           'bebida',  1200),
  ('80000000-0000-4000-8000-000000000006', 'Refrigerante',      'bebida',   700),
  ('80000000-0000-4000-8000-000000000007', 'Água',              'bebida',   400)
on conflict do nothing;

-- -----------------------------------------------------------------------------
-- Modelos de pacote
-- -----------------------------------------------------------------------------
insert into public.package_templates (id, nome, descricao, preco_centavos, tem_validade, validade_dias)
values
  ('30000000-0000-4000-8000-000000000001', 'Padrão: 3 Barbas + 1 Cabelo e Barba',
   'Pacote mais vendido. Sem prazo: encerra quando os créditos acabarem.', 15000, false, null),
  ('30000000-0000-4000-8000-000000000002', '4 Barbas',
   'Ideal para quem mantém a barba sempre alinhada. Sem prazo.', 12000, false, null),
  ('30000000-0000-4000-8000-000000000003', '2 Barbas + 2 Cabelos',
   'Válido por 30 dias a partir do pagamento.', 14000, true, 30)
on conflict (id) do nothing;

insert into public.package_template_items (template_id, service_id, quantidade)
values
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 3),
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000003', 1),
  ('30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', 4),
  ('30000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000002', 2),
  ('30000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001', 2)
on conflict (template_id, service_id) do nothing;

-- -----------------------------------------------------------------------------
-- Pacotes vendidos (exemplos para as próximas fases)
-- -----------------------------------------------------------------------------

-- Lucas: pacote Padrão pago hoje via Pix, sem trava de data
insert into public.client_packages (id, client_id, template_id, nome_pacote_snapshot, data_pagamento,
                                    data_vencimento, valor_pago_centavos, forma_pagamento)
select '40000000-0000-4000-8000-000000000001', p.id, '30000000-0000-4000-8000-000000000001',
       'Padrão: 3 Barbas + 1 Cabelo e Barba', public.hoje_sp(), null, 15000, 'pix'
from public.profiles p
where p.auth_user_id = '00000000-0000-4000-8000-000000000101'
on conflict (id) do nothing;

insert into public.client_package_credits (client_package_id, service_id, quantidade_total)
values
  ('40000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 3),
  ('40000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000003', 1)
on conflict (client_package_id, service_id) do nothing;

-- João (caderneta): "4 Barbas" pago há 10 dias, 2 já usadas antes do sistema
insert into public.client_packages (id, client_id, template_id, nome_pacote_snapshot, data_pagamento,
                                    data_vencimento, valor_pago_centavos, forma_pagamento)
values ('40000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000201',
        '30000000-0000-4000-8000-000000000002', '4 Barbas', public.hoje_sp() - 10, null, 12000, 'dinheiro')
on conflict (id) do nothing;

insert into public.client_package_credits (client_package_id, service_id, quantidade_total, quantidade_usada)
values ('40000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', 4, 2)
on conflict (client_package_id, service_id) do nothing;

insert into public.package_usage_logs (id, client_package_id, service_id, tipo_movimentacao, quantidade,
                                       observacao, registrado_por)
select '50000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000002',
       '20000000-0000-4000-8000-000000000002', 'migracao_inicial', 2,
       'Saldo migrado da caderneta: 2 de 4 barbas já utilizadas.', p.id
from public.profiles p
where p.auth_user_id = '00000000-0000-4000-8000-000000000001'
on conflict (id) do nothing;

-- -----------------------------------------------------------------------------
-- Agendamentos de exemplo (amanhã) — o de pacote reserva 1 crédito via trigger
-- (inseridos direto, como a equipe faria; o app usa a RPC agendar_horario)
-- -----------------------------------------------------------------------------
insert into public.appointments (id, client_id, barber_id, service_id, client_package_id,
                                 data_hora_inicio, data_hora_fim, tipo)
select '60000000-0000-4000-8000-000000000001', c.id, b.id,
       '20000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000001',
       ((public.hoje_sp() + 1) + time '10:00') at time zone 'America/Sao_Paulo',
       ((public.hoje_sp() + 1) + time '11:00') at time zone 'America/Sao_Paulo',
       'pacote'
from public.profiles c, public.profiles b
where c.auth_user_id = '00000000-0000-4000-8000-000000000101'
  and b.auth_user_id = '00000000-0000-4000-8000-000000000002'
on conflict (id) do nothing;

insert into public.appointments (id, client_id, barber_id, service_id, client_package_id,
                                 data_hora_inicio, data_hora_fim, tipo)
select '60000000-0000-4000-8000-000000000002', c.id, b.id,
       '20000000-0000-4000-8000-000000000001', null,
       ((public.hoje_sp() + 1) + time '14:00') at time zone 'America/Sao_Paulo',
       ((public.hoje_sp() + 1) + time '15:00') at time zone 'America/Sao_Paulo',
       'avulso'
from public.profiles c, public.profiles b
where c.auth_user_id = '00000000-0000-4000-8000-000000000102'
  and b.auth_user_id = '00000000-0000-4000-8000-000000000001'
on conflict (id) do nothing;

-- -----------------------------------------------------------------------------
-- Expediente (0 = domingo ... 6 = sábado) e folgas
--   Rafael: ter a sáb, 09:00–19:00, almoço 12:00–13:00
--   Diego:  seg a sáb, 10:00–20:00, almoço 13:00–14:00
-- -----------------------------------------------------------------------------
insert into public.barber_hours (barber_id, dia_semana, hora_abertura, hora_fechamento, almoco_inicio, almoco_fim, ativo)
select p.id, d.dia, time '09:00', time '19:00', time '12:00', time '13:00', d.dia between 2 and 6
from public.profiles p cross join generate_series(0, 6) as d (dia)
where p.auth_user_id = '00000000-0000-4000-8000-000000000001'
on conflict (barber_id, dia_semana) do nothing;

insert into public.barber_hours (barber_id, dia_semana, hora_abertura, hora_fechamento, almoco_inicio, almoco_fim, ativo)
select p.id, d.dia, time '10:00', time '20:00', time '13:00', time '14:00', d.dia between 1 and 6
from public.profiles p cross join generate_series(0, 6) as d (dia)
where p.auth_user_id = '00000000-0000-4000-8000-000000000002'
on conflict (barber_id, dia_semana) do nothing;

-- Diego de folga daqui a 5 dias
insert into public.schedule_blocks (id, barber_id, inicio, fim, motivo)
select '70000000-0000-4000-8000-000000000001', p.id,
       (public.hoje_sp() + 5)::timestamp at time zone 'America/Sao_Paulo',
       (public.hoje_sp() + 6)::timestamp at time zone 'America/Sao_Paulo',
       'Folga'
from public.profiles p
where p.auth_user_id = '00000000-0000-4000-8000-000000000002'
on conflict (id) do nothing;

-- Feriados nacionais (Natal etc.) já vêm bloqueados pelo schema (carga 2026–2028).
