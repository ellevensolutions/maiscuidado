# Mais Cuidados — prontuário digital compartilhado

Web app (PWA) para a família centralizar consultas, exames e documentos de quem precisa de cuidados, com agenda, acompanhante por consulta, perfis com acesso limitado e push notifications no celular.

**Stack:** Next.js 15 (App Router, Server Actions) · Supabase (Auth, Postgres + RLS, Storage) · Web Push (VAPID) · Tailwind 4 · Fly.io (São Paulo).

## Funcionalidades

| Área | O que faz |
|---|---|
| Prontuários | Vários pacientes por usuário e vários usuários por paciente (pronto para multi-família/SaaS). |
| Ficha | Alergias, condições, medicamentos, tipo sanguíneo, plano de saúde, observações. |
| Agenda | Consultas, exames, retornos, procedimentos e terapias, com situação (agendado/realizado/cancelado), local (abre no Maps) e preparo. |
| Acompanhante | Em cada compromisso: um membro do app ou uma pessoa sem conta (texto livre). |
| O que foi dito | Resumo e próximos passos, mais **anotações com autor e horário**, que funcionam como protocolo. |
| Documentos | Upload de PDF e fotos (câmera do celular), categorias (exame, laudo, relatório, pedido médico, receita, atestado), vínculo com a consulta, busca e filtros. Abertos por URL assinada de 2 minutos. |
| Família | Convites por link (WhatsApp/compartilhar), papéis e remoção. |
| Push | Aviso de novo agendamento ou remarcação, aviso ao acompanhante indicado e lembretes **24h e 2h antes**. |

### Papéis

| Papel | Acesso |
|---|---|
| Administrador | Tudo, mais a gestão de membros e convites. |
| Familiar / Paciente | Vê e edita a ficha, a agenda e os documentos. |
| Acompanhante / cuidador | Vê a ficha básica e **apenas as consultas em que foi indicado**. Nelas, pode adicionar anotações e anexar documentos. Recebe push dessas consultas. |

As regras ficam no banco (RLS), não só na interface. Estão em `supabase/migrations/0001_init.sql`.

## Configuração

1. **Supabase:** crie um projeto e rode `supabase/migrations/0001_init.sql` no SQL Editor (ou `supabase db push`). Isso também cria o bucket privado `documents`.
2. **E-mail (Resend + Supabase):** verifique o domínio `maiscuidados.app` na Resend (Domains). Em **Authentication > Emails > SMTP Settings**, ative o Custom SMTP: host `smtp.resend.com`, porta `465`, usuário `resend`, senha = API key da Resend, remetente `informativo@maiscuidados.app`.
   Nos templates **Magic Link** e **Confirm signup**, use o assunto `Seu código de acesso ao Mais Cuidados App` e inclua `{{ .Token }}` no corpo. O login usa código de 6 dígitos, que funciona dentro do app instalado no iPhone (onde links abrem fora do app).
   Em **Authentication > URL Configuration**: Site URL `https://www.maiscuidados.app` e Redirect URLs `https://www.maiscuidados.app/auth/callback` e `http://localhost:3000/auth/callback`.
3. **Variáveis:** copie `.env.example` para `.env.local` e gere as chaves de push com `npm run vapid`.
4. Rode:
   ```bash
   npm install
   npm run dev
   ```
5. **Deploy (Fly.io, região São Paulo `gru`):** veja a seção [Deploy no Fly.io](#deploy-no-flyio).
6. **Lembretes:** a rota `/api/cron/reminders` precisa rodar a cada 15 minutos. Habilite `pg_cron` e `pg_net` (Database > Extensions) e rode `supabase/cron.sql`, trocando `SEU_CRON_SECRET`.

## Deploy no Fly.io

O app roda em São Paulo (`gru`), ao lado do banco do Supabase (`sa-east-1`).

1. Instale e entre no Fly: `brew install flyctl` e `fly auth login`.
2. Preencha em `fly.toml > [build.args]` a **publishable/anon key** do Supabase e a **VAPID public key**. São valores públicos.
3. Crie o app sem fazer deploy:
   ```bash
   fly launch --copy-config --no-deploy --name maiscuidados --region gru
   ```
4. Cadastre os segredos (nunca no repositório):
   ```bash
   fly secrets set SUPABASE_SERVICE_ROLE_KEY=... VAPID_PRIVATE_KEY=... CRON_SECRET=...
   ```
5. Publique: `fly deploy`. O app fica em `https://maiscuidados.fly.dev`.
6. Domínio:
   ```bash
   fly certs add www.maiscuidados.app
   fly certs add maiscuidados.app
   fly ips list
   ```
   No DNS do domínio, crie:
   - `www` → **CNAME** `maiscuidados.fly.dev`
   - `@` → **A** com o IPv4 e **AAAA** com o IPv6 mostrados por `fly ips list`

   Não apague os registros da Resend. O app redireciona `maiscuidados.app` para `www.maiscuidados.app`.
7. Confira com `fly certs show www.maiscuidados.app` até aparecer **Ready**.

A cada mudança, rode `fly deploy`. Os logs ficam em `fly logs`.

## Push no celular

| Dispositivo | Como funciona |
|---|---|
| Android (Chrome) | Abrir o site, ir em Configurações e tocar em "Ativar notificações". Instalar na tela inicial é opcional, mas recomendado. |
| iPhone (iOS 16.4+) | Abrir no **Safari**, tocar em Compartilhar e depois em **Adicionar à Tela de Início**. Abrir pelo ícone, ir em Configurações e ativar. O app mostra esse passo a passo. |
| Computador | Chrome, Edge e Firefox funcionam direto. |

Cada aparelho precisa ativar as notificações uma vez. O botão "Enviar teste" confirma que está funcionando.

## Estrutura

```
app/
  page.tsx                    lista de prontuários + criar
  login/                      login por código de e-mail
  convite/[token]/            aceitar convite
  configuracoes/              push + dados do usuário
  icons/[file]/               ícones do app gerados em código
  p/[id]/                     início (ficha + próximos + documentos)
    ficha/                    editar ficha
    agenda/ nova/ [apptId]/ editar/
    documentos/
    familia/                  membros e convites
    actions.ts                server actions
  api/
    documentos/[docId]        URL assinada
    push/subscribe | test
    cron/reminders            lembretes
components/                   formulários, upload, push, navegação
lib/                          supabase, push, notificações, datas, rótulos
public/sw.js                  service worker (push)
supabase/                     migração e cron
```

## Segurança e LGPD

São dados de saúde (dados sensíveis pela LGPD).

**Já está implementado:**
- RLS em todas as tabelas.
- Bucket privado e URLs assinadas curtas.
- Service role usado só no servidor.
- Convites amarrados ao e-mail convidado e com validade de 14 dias.

**Recomendado antes de abrir para outras famílias:**
- Termo de consentimento e política de privacidade.
- Região do Supabase em São Paulo (`sa-east-1`).
- Backups ativos.
- Log de auditoria de acessos.

## Próximos passos sugeridos

- Medicamentos com horários e lembretes de dose.
- Exportar o prontuário em PDF para levar a uma consulta nova.
- Gráficos de evolução de exames (glicemia, pressão, colesterol).
- Leitura automática de PDFs de exames (OCR/IA) para preencher título, data e valores.
- Notificação por WhatsApp como alternativa ao push.
