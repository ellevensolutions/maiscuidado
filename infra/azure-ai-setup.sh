#!/usr/bin/env bash
# =====================================================================
# Mais Cuidados — ativa áudio (Azure AI Speech) e assistente (Claude)
# Rodar UMA vez, depois do azure-setup.sh.
#
#   export ANTHROPIC_API_KEY=...   # console.anthropic.com > API Keys
#   bash infra/azure-ai-setup.sh
# =====================================================================
set -euo pipefail

RG="rg-maiscuidados"
APP="maiscuidados"
LOCATION="brazilsouth"
SPEECH="speech-maiscuidados"
ANTHROPIC_API_KEY="${ANTHROPIC_API_KEY:?defina ANTHROPIC_API_KEY}"

echo "==> Recurso Azure AI Speech em São Paulo (o áudio não sai do Brasil)"
az provider register --namespace Microsoft.CognitiveServices --wait
if ! az cognitiveservices account show -n "$SPEECH" -g "$RG" -o none 2>/dev/null; then
  az cognitiveservices account create -n "$SPEECH" -g "$RG" -l "$LOCATION" \
    --kind SpeechServices --sku S0 --yes -o none
fi
SPEECH_KEY=$(az cognitiveservices account keys list -n "$SPEECH" -g "$RG" --query key1 -o tsv)

echo "==> Segredos e variáveis no Container App"
az containerapp secret set -n "$APP" -g "$RG" \
  --secrets "anthropic-api-key=$ANTHROPIC_API_KEY" "azure-speech-key=$SPEECH_KEY" -o none
az containerapp update -n "$APP" -g "$RG" \
  --set-env-vars \
    ANTHROPIC_API_KEY=secretref:anthropic-api-key \
    AZURE_SPEECH_KEY=secretref:azure-speech-key \
    AZURE_SPEECH_REGION="$LOCATION" \
    ANTHROPIC_MODEL=claude-sonnet-5-5 \
    AI_DAILY_LIMIT_ASSISTANT=60 \
    AI_DAILY_LIMIT_TRANSCRIPTION=30 \
  -o none

echo "==> Pronto. Para testar localmente, copie para o .env.local:"
echo "AZURE_SPEECH_KEY=$SPEECH_KEY"
echo "AZURE_SPEECH_REGION=$LOCATION"
