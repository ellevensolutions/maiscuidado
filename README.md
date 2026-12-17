# Mais Cuidados — prontuário digital compartilhado

Web app (PWA) para a família centralizar consultas, exames e documentos de quem precisa de cuidados, com agenda, acompanhante por consulta, perfis com acesso limitado e push notifications no celular.

**Stack:** Next.js 15 (App Router, Server Actions) · Supabase (Auth, Postgres + RLS, Storage) · Web Push (VAPID) · Tailwind 4.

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
   Em **Authentication > URL Configuration**: Site URL `https://maiscuidados.app` e Redirect URLs `https://maiscuidados.app/auth/callback` e `http://localhost:3000/auth/callback`.
3. **Variáveis:** copie `.env.example` para `.env.local` e gere as chaves de push com `npm run vapid`.
4. Rode:
   ```bash
   npm install
   npm run dev
   ```
5. **Deploy (Vercel):** importe o repositório, configure as mesmas variáveis e adicione o domínio `maiscuidados.app` em **Settings > Domains**. Use `NEXT_PUBLIC_APP_URL=https://maiscuidados.app`, porque ele é usado nos links de convite.
6. **Lembretes:** a rota `/api/cron/reminders` precisa rodar a cada 15 minutos. No plano gratuito da Vercel, o cron só roda 1 vez por dia (`vercel.json`), então use o `supabase/cron.sql` (pg_cron + pg_net), trocando o `CRON_SECRET`.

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
