-- =============================================================================
-- Patch 21/12/2026 — despesas (saídas do caixa)
--   Tabela expenses com RLS só para o admin, GRANTs e travas de categoria/forma/valor.
--   Se já existir uma public.expenses com outro formato, o script para e explica (apague-a se estiver vazia).
-- Idempotente: pode ser executado mais de uma vez. Rodar DEPOIS do patch de 17/12.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- Despesas (saídas do caixa) — 21/12/2026
--   Só o admin lê e escreve (RLS). Valor em centavos; data de calendário no fuso da barbearia.
-- -----------------------------------------------------------------------------

-- Tabela criada antes à mão com outro formato: pede para apagar (se vazia) em vez de seguir com tipos errados
do $$
declare
  v_errado text;
begin
  if to_regclass('public.expenses') is null then
    return;
  end if;
  select string_agg(format('%s (esperado %s)', e.coluna, e.tipo), ', ') into v_errado
  from (values
    ('id', 'uuid'), ('description', 'text'), ('category', 'text'), ('amount', 'integer'),
    ('expense_date', 'date'), ('payment_method', 'text'), ('barber_id', 'uuid'), ('notes', 'text'),
    ('created_at', 'timestamp with time zone')
  ) e (coluna, tipo)
  left join information_schema.columns c
    on c.table_schema = 'public' and c.table_name = 'expenses' and c.column_name = e.coluna
  where c.data_type is distinct from e.tipo;
  if v_errado is not null then
    raise exception 'A tabela public.expenses já existe com outro formato: %. Se estiver vazia, rode "drop table public.expenses;" e execute este script de novo.', v_errado;
  end if;
end $$;

create table if not exists public.expenses (
  id              uuid primary key default gen_random_uuid(),
  description     text not null,
  category        text not null,
  amount          integer not null,
  expense_date    date not null default public.hoje_sp(),
  payment_method  text not null,
  barber_id       uuid references public.profiles (id) on delete set null,
  notes           text,
  created_at      timestamptz not null default now()
);
comment on table public.expenses is 'Saídas do caixa (aluguel, insumos, pagamento de barbeiros...). Só o admin acessa.';
comment on column public.expenses.amount is 'Valor em centavos.';
comment on column public.expenses.barber_id is 'Barbeiro pago (categoria pagamento_barbeiros); opcional.';

-- Regras recriadas pelo nome: rodar de novo não duplica
alter table public.expenses drop constraint if exists expenses_description_ck;
alter table public.expenses add constraint expenses_description_ck
  check (char_length(btrim(description)) between 2 and 120);
alter table public.expenses drop constraint if exists expenses_category_ck;
alter table public.expenses add constraint expenses_category_ck
  check (category in ('aluguel', 'insumos', 'pagamento_barbeiros', 'contas_fixas', 'outros'));
alter table public.expenses drop constraint if exists expenses_amount_ck;
alter table public.expenses add constraint expenses_amount_ck check (amount > 0 and amount <= 10000000);
alter table public.expenses drop constraint if exists expenses_payment_method_ck;
alter table public.expenses add constraint expenses_payment_method_ck
  check (payment_method in ('pix', 'dinheiro', 'cartao'));
alter table public.expenses drop constraint if exists expenses_notes_ck;
alter table public.expenses add constraint expenses_notes_ck check (notes is null or char_length(notes) <= 500);

create index if not exists expenses_data_idx on public.expenses (expense_date);

alter table public.expenses enable row level security;

drop policy if exists expenses_admin on public.expenses;
create policy expenses_admin on public.expenses
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

revoke all on public.expenses from anon, authenticated;
grant select, insert, update, delete on public.expenses to authenticated;
grant all on public.expenses to service_role;

commit;

notify pgrst, 'reload schema';
