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

## Subindo para produção (Vercel + Supabase)

### 1. Banco (Supabase)
1. Crie um projeto **novo** para produção (região `South America (São Paulo)`), separado do de desenvolvimento.
2. **Database → Extensions**: habilite `pg_cron` (expira pacotes vencidos toda madrugada; opcional, mas recomendado).
   `pgcrypto` e `btree_gist` o próprio `schema.sql` habilita.
3. **SQL Editor**: cole e rode `supabase/schema.sql`. **Não** rode o `seed.sql` (dados fictícios).
   - Banco que já existia: rode só os `supabase/patches/` ainda não aplicados, **em ordem de data**.
     Aplique os patches **antes** de publicar o código novo (o app da Fase 4 depende das RPCs do patch `painel-rls-revisao`).
   - Se habilitou o `pg_cron` depois do schema, rode de novo `supabase/patches/2026-12-12_painel-rls-revisao.sql` para agendar o job.
4. **Authentication → Providers → Email**: ative e-mail/senha. **Desligue "Confirm email"**: o cadastro entra direto em `/app`, sem passar pela caixa de entrada. Deixe **Minimum password length = 6** e **Password requirements** sem exigências (o app aceita senha só de números).
5. **Authentication → URL Configuration**: `Site URL = https://seu-dominio.com.br` e, em *Redirect URLs*,
   `https://seu-dominio.com.br/auth/callback` (e `https://*.vercel.app/auth/callback` se for testar previews).
6. **Authentication → SMTP**: configure um SMTP próprio (Resend, Brevo...). O SMTP padrão do Supabase tem limite baixo de envios.
7. Primeiro administrador: cadastre-se pelo app em `/cadastro` e, no SQL Editor, promova a conta:
   ```sql
   update public.profiles set role = 'admin' where email = 'dono@seu-dominio.com.br';
   ```
   Para o segundo barbeiro: ele se cadastra e o admin roda o mesmo comando com `role = 'barber'`.
   Depois, ajuste o expediente em **Agenda → Expediente e folgas**.

### 2. App (Vercel)
1. Suba o repositório para o GitHub e, na Vercel, **Add New → Project** → importe o repositório (framework detectado: Next.js).
2. **Environment Variables** (Production; repita em Preview apontando para o Supabase de dev, se quiser):
   | Variável | Valor |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | `https://<ref>.supabase.co` (Project Settings → API) |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | chave `sb_publishable_...` (ou a anon key legada) |
   | `NEXT_PUBLIC_SITE_URL` | `https://seu-dominio.com.br` (sem barra no final) |

   | `CRON_SECRET` | segredo longo e aleatório (protege `/api/cron/lembretes`; a Vercel envia sozinha no cron) |

   Nunca cadastre a `service_role` com prefixo `NEXT_PUBLIC_`. Ela só entra (sem prefixo) quando o lembrete automático for ativado — ver abaixo.
3. **Deploy**. Depois, em **Settings → Domains**, adicione o domínio e aponte o DNS como a Vercel indicar
   (HTTPS é obrigatório para o PWA instalar e para o Service Worker funcionar — a Vercel já entrega).
4. Variáveis `NEXT_PUBLIC_*` entram no build: mudou alguma, faça **Redeploy**.

### 3. Conferência pós-deploy (5 min, no celular)
- [ ] Login do admin cai em `/admin`; o painel mostra o card **Receita recebida no mês**. Login do barbeiro **não** mostra esse card.
- [ ] Cadastrar um cliente da caderneta, ativar o pacote e abrir o convite pelo WhatsApp.
- [ ] Pelo convite, criar a conta do cliente; em `/app`, agendar com crédito do pacote e ver a reserva no saldo.
- [ ] Na agenda da equipe: botão do WhatsApp (lembrete), **Concluir atendimento** e o crédito consumido no perfil do cliente.
- [ ] **Vender produto / bebida** no painel: entra no Financeiro do dia em "Produtos e bebidas".
- [ ] Concluir um avulso com **Lançar na caderneta**: aparece em *Financeiro → A receber*, fora do caixa; ao receber, entra no caixa do dia.
- [ ] Agenda: tocar num horário livre → **Bloquear Horário**; tocar no bloqueio → **Desbloquear Horário**; tocar no cabeçalho do dia → **Bloquear Dia Inteiro** e **Liberar Dia**.
- [ ] Financeiro: **+ Lançar Despesa** e conferir Entradas / Saídas / Resultado do dia e do mês.
- [ ] Criar uma conta em `/cadastro`: entra direto em `/app`, sem e-mail de confirmação.
- [ ] *Painel → Lembretes* → **Enviar WhatsApp**: abrir o link recebido, tocar em **Confirmar horário** e ver o check verde na agenda.
- [ ] Android/Chrome: aparece o banner **Instalar**; iPhone/Safari: as instruções *Compartilhar → Adicionar à Tela de Início*.
- [ ] Modo avião: aparece a faixa vermelha e os botões de agendar/baixa/venda ficam travados.
- [ ] Lighthouse (aba *PWA/Best practices*) sem erros de manifest/Service Worker.

### 4. Lembretes pelo WhatsApp
- **Semi-automático (já funciona)**: *Painel → Lembretes*. De manhã, a aba "Hoje à tarde"; à tarde, "Manhã seguinte".
  "Enviar WhatsApp" abre a conversa com a mensagem e o link `/confirmar/...`; o cliente confirma ou cancela sem login
  e a agenda mostra o check verde.
- **Automático (para ativar depois)**: o `vercel.json` já agenda `/api/cron/lembretes` às 08:00 e 18:00 (Brasília).
  Enquanto faltar configuração, o cron só responde "desativado". Para ligar:
  1. No WhatsApp Manager (Meta), aprove um template de **Utilidade** (modelo em `src/lib/whatsapp-meta.ts`), com botão de URL
     `https://seu-dominio.com.br/confirmar/{{1}}`.
  2. Na Vercel, cadastre `SUPABASE_SERVICE_ROLE_KEY`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` e
     `WHATSAPP_TEMPLATE_LEMBRETE` (nome do template) e faça **Redeploy**.
  3. Teste: `curl -H "Authorization: Bearer <CRON_SECRET>" "https://seu-dominio.com.br/api/cron/lembretes?turno=hoje_tarde"`.

### Atualizações futuras
1. Mudança de banco: rode o novo patch de `supabase/patches/` no SQL Editor de produção **antes** do deploy.
2. `git push` na branch de produção → a Vercel publica sozinha.
3. Mudou `public/sw.js`? Suba a constante `VERSAO` para forçar a troca do cache nos aparelhos.

Arquitetura, convenções e regras de negócio: [CLAUDE.md](./CLAUDE.md). Andamento: [PROGRESS.md](./PROGRESS.md).
