#!/usr/bin/env bash
# =====================================================================
# Mais Cuidados — configuração inicial no Azure (rodar UMA vez)
# Região: Brazil South (São Paulo) · Container Apps no plano Consumption
# Réplicas: 0 a 2 (dorme quando não há uso) · 0,25 vCPU / 0,5 GiB
#
# Pré-requisitos: Azure CLI (brew install azure-cli) e `az login`.
# Rode passo a passo (copiando os blocos) ou: bash infra/azure-setup.sh
# =====================================================================
set -euo pipefail

LOCATION="brazilsouth"
RG="rg-maiscuidados"
ENV_NAME="cae-maiscuidados"
APP="maiscuidados"
IMAGE="ghcr.io/ellevensolutions/maiscuidado:latest"

# ---- Preencha antes de rodar (NÃO faça commit destes valores) --------
GHCR_USER="ellevensolutions"          # usuário GitHub dono do token abaixo
GHCR_TOKEN="${GHCR_TOKEN:?defina GHCR_TOKEN (PAT classic com read:packages)}"
SUPABASE_SERVICE_ROLE_KEY="${SUPABASE_SERVICE_ROLE_KEY:?defina SUPABASE_SERVICE_ROLE_KEY}"
VAPID_PRIVATE_KEY="${VAPID_PRIVATE_KEY:?defina VAPID_PRIVATE_KEY}"
CRON_SECRET="${CRON_SECRET:?defina CRON_SECRET}"
NEXT_PUBLIC_SUPABASE_URL="https://gxlvunafydcfjtejcxia.supabase.co"
NEXT_PUBLIC_SUPABASE_ANON_KEY="${NEXT_PUBLIC_SUPABASE_ANON_KEY:?defina NEXT_PUBLIC_SUPABASE_ANON_KEY}"
NEXT_PUBLIC_VAPID_PUBLIC_KEY="${NEXT_PUBLIC_VAPID_PUBLIC_KEY:?defina NEXT_PUBLIC_VAPID_PUBLIC_KEY}"
# ----------------------------------------------------------------------

echo "==> Extensão e provedores"
az extension add --name containerapp --upgrade --yes --only-show-errors
az provider register --namespace Microsoft.App --wait
az provider register --namespace Microsoft.OperationalInsights --wait

echo "==> Resource group e ambiente (São Paulo)"
az group create -n "$RG" -l "$LOCATION" -o none
az containerapp env create -n "$ENV_NAME" -g "$RG" -l "$LOCATION" -o none

echo "==> Container App (imagem provisória; o GitHub Actions publica a real)"
az containerapp create \
  --name "$APP" --resource-group "$RG" --environment "$ENV_NAME" \
  --image mcr.microsoft.com/k8se/quickstart:latest \
  --ingress external --target-port 80 \
  --cpu 0.25 --memory 0.5Gi \
  --min-replicas 0 --max-replicas 2 \
  --secrets \
    supabase-service-role="$SUPABASE_SERVICE_ROLE_KEY" \
    vapid-private-key="$VAPID_PRIVATE_KEY" \
    cron-secret="$CRON_SECRET" \
  --env-vars \
    NODE_ENV=production \
    VAPID_SUBJECT=mailto:informativo@maiscuidados.app \
    NEXT_PUBLIC_SUPABASE_URL="$NEXT_PUBLIC_SUPABASE_URL" \
    NEXT_PUBLIC_SUPABASE_ANON_KEY="$NEXT_PUBLIC_SUPABASE_ANON_KEY" \
    NEXT_PUBLIC_VAPID_PUBLIC_KEY="$NEXT_PUBLIC_VAPID_PUBLIC_KEY" \
    NEXT_PUBLIC_APP_URL=https://www.maiscuidados.app \
    SUPABASE_SERVICE_ROLE_KEY=secretref:supabase-service-role \
    VAPID_PRIVATE_KEY=secretref:vapid-private-key \
    CRON_SECRET=secretref:cron-secret \
  -o none

echo "==> Acesso do Azure à imagem privada no GitHub Container Registry"
az containerapp registry set -n "$APP" -g "$RG" \
  --server ghcr.io --username "$GHCR_USER" --password "$GHCR_TOKEN" -o none

echo "==> Service principal para o GitHub Actions (restrito a este resource group)"
RG_ID=$(az group show -n "$RG" --query id -o tsv)
echo
echo "Copie o JSON abaixo para o secret AZURE_CREDENTIALS do repositório:"
az ad sp create-for-rbac --name "gh-maiscuidados-deploy" --role contributor --scopes "$RG_ID" --json-auth

echo
echo "==> Endereço provisório:"
az containerapp show -n "$APP" -g "$RG" --query properties.configuration.ingress.fqdn -o tsv
echo "==> Para o domínio, veja 'Domínio próprio' no README."
