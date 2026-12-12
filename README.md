# Velho Barba — PWA

Agendamento online e controle de pacotes para a barbearia (substitui as cadernetas).

## Rodando localmente
1. `npm install`
2. Crie um projeto no [Supabase](https://supabase.com) e rode, no **SQL Editor**, `supabase/schema.sql` e depois `supabase/seed.sql`.
   Banco que já existia? Rode também, em ordem de data, os scripts de `supabase/patches/` ainda não aplicados (são idempotentes).
3. `cp .env.example .env.local` e preencha as variáveis (veja o próprio arquivo).
4. No Supabase: **Authentication → URL Configuration** → `Site URL = http://localhost:3000` e adicione `http://localhost:3000/auth/callback` em *Redirect URLs*.
5. `npm run dev` e acesse http://localhost:3000

Logins de teste (senha `Teste@123`): `rafael.admin@example.com` (admin), `diego.barbeiro@example.com` (barbeiro), `lucas.cliente@example.com` (cliente).
Convite de teste: http://localhost:3000/convite/convite-teste-joao-0001

Arquitetura, convenções e regras de negócio: [CLAUDE.md](./CLAUDE.md). Andamento: [PROGRESS.md](./PROGRESS.md).
