# Mais Cuidados — prontuário digital compartilhado

Web app (PWA) para a família centralizar consultas, exames e documentos de quem precisa de cuidados, com agenda, acompanhante por consulta, perfis com acesso limitado e push notifications no celular.

**Stack:** Next.js 15 (App Router, Server Actions) · Supabase (Auth, Postgres + RLS, Storage) · Web Push (VAPID) · Tailwind 4 · Azure Container Apps (São Paulo).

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
| Remédios | Nome, posologia, como tomar, horários (com atalho "de X em X horas"), dias da semana, início/fim ou uso contínuo e "se necessário". **Push na hora da dose** para quem ativar e **aviso de atraso** se ninguém registrar em 30 min. "✔ Tomou / pular" por dose, com quem registrou. |
| Áudio da consulta | Gravação no celular (ou envio de arquivo), transcrição em pt-BR pelo **Azure AI Speech em São Paulo** e resumo sugerido pelo **Claude** (o que foi dito, próximos passos e pontos de atenção). A pessoa revisa antes de salvar. |
| Assistente | Perguntas e **ações** por texto ou voz: agendar, remarcar, cancelar, marcar como realizada, registrar resumo e anotações, atualizar a ficha, convidar pessoas e **guardar fotos/PDFs** (o Claude lê o documento, identifica tipo, data e médico e sugere a consulta). Toda ação vira um **cartão para confirmar** antes de salvar. Responde só com o que está registrado e orienta 192 em sinais de alarme. Respeita o nível de acesso de quem usa. |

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
5. **Deploy (Azure Container Apps, São Paulo):** veja a seção [Deploy no Azure](#deploy-no-azure).
6. **Lembretes:** a rota `/api/cron/reminders` roda a cada 30 minutos. Habilite `pg_cron` e `pg_net` (Database > Extensions) e rode `supabase/cron.sql`, trocando `SEU_CRON_SECRET`.

## Deploy no Azure

O app roda no **Azure Container Apps em Brazil South (São Paulo)**, ao lado do banco do Supabase. Ele **dorme quando não há uso** (0 réplicas) e acorda sozinho no próximo acesso, com 2–5 s de espera nesse primeiro acesso. Com 0,25 vCPU / 0,5 GiB e uso familiar, o consumo fica dentro da cota gratuita mensal do Azure.

A imagem fica no **GitHub Container Registry** (grátis) e cada `git push` na `main` publica uma nova versão pelo GitHub Actions (`.github/workflows/deploy.yml`).

### 1. Configuração inicial (uma vez)

1. Instale e entre no Azure CLI: `brew install azure-cli` e `az login`.
2. Crie um token do GitHub para o Azure baixar a imagem: GitHub > Settings > Developer settings > Personal access tokens (classic) > **read:packages**.
3. Rode o script, informando os valores pelo terminal (eles não ficam salvos no repositório):
   ```bash
   export GHCR_TOKEN=... SUPABASE_SERVICE_ROLE_KEY=... VAPID_PRIVATE_KEY=... CRON_SECRET=...
   export NEXT_PUBLIC_SUPABASE_ANON_KEY=... NEXT_PUBLIC_VAPID_PUBLIC_KEY=...
   bash infra/azure-setup.sh
   ```
   No final, o script mostra um **JSON** (credencial do deploy) e o **endereço provisório** do app.

### 2. GitHub (uma vez)

No repositório, em **Settings > Secrets and variables > Actions**:

| Tipo | Nome | Valor |
|---|---|---|
| Secret | `AZURE_CREDENTIALS` | o JSON mostrado pelo script |
| Variable | `NEXT_PUBLIC_SUPABASE_URL` | `https://gxlvunafydcfjtejcxia.supabase.co` |
| Variable | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | publishable/anon key |
| Variable | `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | VAPID public key |
| Variable | `NEXT_PUBLIC_APP_URL` | `https://www.maiscuidados.app` |

Depois, em **Actions > Deploy (Azure Container Apps) > Run workflow**, publique a primeira versão. As próximas saem sozinhas a cada push.

### 3. Domínio próprio (www.maiscuidados.app)

```bash
az containerapp show -n maiscuidados -g rg-maiscuidados --query properties.configuration.ingress.fqdn -o tsv
az containerapp show -n maiscuidados -g rg-maiscuidados --query properties.customDomainVerificationId -o tsv
```

No DNS do domínio, crie:
- `www` → **CNAME** com o endereço (fqdn) do primeiro comando
- `asuid.www` → **TXT** com o código do segundo comando

Depois vincule o domínio com certificado HTTPS gratuito:
```bash
az containerapp hostname add  -n maiscuidados -g rg-maiscuidados --hostname www.maiscuidados.app
az containerapp hostname bind -n maiscuidados -g rg-maiscuidados --hostname www.maiscuidados.app \
  --environment cae-maiscuidados --validation-method CNAME
```

**Domínio sem www (opcional):** o app já redireciona `maiscuidados.app` para `www`. Para isso, crie no DNS:
- `@` → **A** com o IP do ambiente (`az containerapp env show -n cae-maiscuidados -g rg-maiscuidados --query properties.staticIp -o tsv`)
- `asuid` → **TXT** com o mesmo código de verificação

Depois rode `hostname add` e `hostname bind` com `--hostname maiscuidados.app --validation-method HTTP`.

Não apague os registros DNS da Resend.

### Operação

- **Logs:** `az containerapp logs show -n maiscuidados -g rg-maiscuidados --follow`
- **Sem espera no primeiro acesso:** `az containerapp update -n maiscuidados -g rg-maiscuidados --min-replicas 1` (sai da cota grátis; ~US$ 5–8/mês).

## Exclusão de arquivos

Rode `supabase/migrations/0004_exclusao_segura.sql`. Documentos, fotos e áudios podem ser excluídos (com confirmação em dois toques) por quem tem acesso completo ou por quem enviou. O arquivo no Storage só pode ser apagado por essas mesmas pessoas, e envios interrompidos podem ser limpos por quem tentou enviar.

## Remédios

1. Rode `supabase/migrations/0003_remedios.sql` no SQL Editor.
2. Rode o bloco 2 de `supabase/cron.sql` (job `maiscuidados-remedios`), trocando `SEU_CRON_SECRET`.
3. Em **Remédios**, cada pessoa que dá o remédio (cuidador, a própria paciente) toca em **Ativar** para receber os alertas.

**Receitas:** ao enviar uma receita pelo chat do assistente, ou salvar um documento na categoria *Receita* (aparece o botão "Ler receita e cadastrar remédios"), o Claude lê a receita, resume no chat e propõe um cartão por remédio, com posologia, horários sugeridos e duração. Com **Confirmar tudo**, a receita é guardada, os remédios são cadastrados com alerta e os alertas de quem confirmou são ativados.

O banco confere a cada minuto (`medication_doses_between`) e só chama `/api/cron/medications` quando há dose no horário ou dose de ~30 min sem registro. Assim o app continua dormindo no resto do tempo. Os horários são de Brasília. Doses do mesmo horário chegam num único aviso.

## Áudio e assistente (IA)

### Configuração (uma vez)

1. Rode `supabase/migrations/0002_audio_assistente.sql` no SQL Editor do Supabase.
2. Crie uma chave em console.anthropic.com > **API Keys** (com créditos na conta).
3. Rode o script, que cria o recurso de fala em **Brazil South** e configura o app:
   ```bash
   export ANTHROPIC_API_KEY=...
   bash infra/azure-ai-setup.sh
   ```
4. Para testar localmente, copie para o `.env.local` as variáveis que o script mostrar, mais `ANTHROPIC_API_KEY`.

### Como funciona

- **Áudio:** o celular grava a 32 kbps (1 hora ≈ 15 MB; limite de 50 MB por arquivo) e envia para o bucket privado. O servidor transcreve com o *fast transcription* do Azure (com separação por pessoa), pede ao Claude um resumo estruturado e avisa por push quando fica pronto. Nada é gravado no prontuário sem revisão.
- **Assistente:** a cada pergunta, o servidor monta o prontuário com o acesso de quem pergunta (RLS) e envia ao Claude com regras rígidas: só responde com o que está registrado, nunca sugere remédio ou dose, e orienta 192 em sinais de alarme. As perguntas por voz são transcritas e não ficam guardadas. "Ler em voz alta" usa a voz do próprio celular.
- **Ações do assistente:** o Claude só *propõe* (ferramentas `criar_compromisso`, `atualizar_compromisso`, `registrar_anotacao`, `atualizar_ficha`, `anexar_documento`, `criar_remedio`, `atualizar_remedio`, `registrar_dose`, `convidar_pessoa`). A execução acontece em `/api/assistente/[id]/executar`, depois da confirmação, com o cliente do usuário (RLS). Acompanhantes só anotam e anexam nas consultas que acompanham e registram doses; só o administrador convida. Exclusões não são feitas pelo assistente.
- **Anexos no chat:** fotos são reduzidas para 1600 px antes de ir para o Claude; PDFs até 6 MB. O arquivo original só é enviado ao Storage quando a pessoa confirma o cartão.
- **Limites diários por pessoa:** 60 perguntas e 30 transcrições, ajustáveis por variáveis de ambiente. Uso registrado em `ai_usage`.

### Custos aproximados (uso familiar)

- Azure AI Speech: cerca de US$ 1 por hora de áudio.
- Claude (`claude-sonnet-5-5`): alguns centavos de dólar por pergunta ou resumo.

### Privacidade

O áudio é transcrito no Brasil (Azure Speech não processa fora da região do recurso). O texto do prontuário é enviado à API da Anthropic para gerar respostas. Informe a família e o paciente e registre o consentimento antes de usar.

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
    assistente/               assistente com Claude
    remedios/                 rotina de remédios e doses
    actions.ts                server actions
  api/
    documentos/[docId]        URL assinada
    push/subscribe | test
    cron/reminders            lembretes
components/                   formulários, upload, push, navegação
lib/                          supabase, push, notificações, datas, rótulos
public/sw.js                  service worker (push)
infra/                        scripts do Azure (app e IA)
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
