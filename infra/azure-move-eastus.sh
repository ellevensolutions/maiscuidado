#!/usr/bin/env bash
# =====================================================================
# Mais Cuidados — mudar o app para o Azure East US (perto do Supabase us-east-1)
#
# Em 3 etapas, rodadas no Terminal do VS Code (depois de `az login`):
#   bash infra/azure-move-eastus.sh copiar    # cria o app novo no East US (o antigo segue no ar)
#   bash infra/azure-move-eastus.sh dominio   # depois de trocar o DNS na GoDaddy
#   bash infra/azure-move-eastus.sh limpar    # depois de conferir tudo: apaga o app de São Paulo
#
# Copia do app atual: imagem, variáveis, segredos, registro do GHCR, escala
# (0 a 2 réplicas) e CPU/memória. Nenhum segredo é impresso nem gravado no repo.
# =====================================================================
set -euo pipefail

RG="rg-maiscuidados"
OLD="maiscuidados"
OLD_ENV="cae-maiscuidados"
NEW="maiscuidados-eus"
NEW_ENV="cae-maiscuidados-eus"
LOC="eastus"
API="2024-03-01"
WWW="www.maiscuidados.app"
ROOT="maiscuidados.app"

need() { command -v "$1" >/dev/null || { echo "Falta o comando '$1' (brew install $2)"; exit 1; }; }
need az azure-cli
need jq jq

wait_ready() {
  echo -n "   aguardando o app ficar pronto"
  for _ in $(seq 1 60); do
    st=$(az containerapp show -n "$NEW" -g "$RG" --query properties.provisioningState -o tsv 2>/dev/null || true)
    [ "$st" = "Succeeded" ] && { echo " ok"; return 0; }
    [ "$st" = "Failed" ] && { echo " FALHOU"; exit 1; }
    echo -n "."; sleep 10
  done
  echo " (demorou demais; confira no portal)"; exit 1
}

copiar() {
  az extension add --name containerapp --upgrade --yes --only-show-errors

  echo "==> 1/3 Ambiente no East US ($NEW_ENV)"
  if ! az containerapp env show -n "$NEW_ENV" -g "$RG" -o none 2>/dev/null; then
    az containerapp env create -n "$NEW_ENV" -g "$RG" -l "$LOC" --logs-destination none -o none
  fi
  ENV_ID=$(az containerapp env show -n "$NEW_ENV" -g "$RG" --query id -o tsv)

  echo "==> 2/3 Copiando o app $OLD -> $NEW"
  WORK=$(mktemp -d)
  trap 'rm -rf "$WORK"' EXIT   # os segredos ficam só em memória/arquivo temporário
  az containerapp show -n "$OLD" -g "$RG" -o json > "$WORK/old.json"
  az containerapp secret list -n "$OLD" -g "$RG" --show-values -o json > "$WORK/secrets.json"
  NEW_ID=$(jq -r .id "$WORK/old.json" | sed "s#/containerApps/$OLD\$#/containerApps/$NEW#")

  jq --arg env "$ENV_ID" --arg loc "$LOC" --slurpfile s "$WORK/secrets.json" '
    {
      location: $loc,
      properties: {
        environmentId: $env,
        configuration: (
          .properties.configuration
          | .secrets = ($s[0] | map({name, value}))
          | .ingress.customDomains = null
          | .ingress.traffic = [{latestRevision: true, weight: 100}]
          | del(.ingress.fqdn)
        ),
        template: (.properties.template | .revisionSuffix = null)
      }
    }' "$WORK/old.json" > "$WORK/new.json"

  az rest --method put \
    --url "https://management.azure.com${NEW_ID}?api-version=${API}" \
    --body "@$WORK/new.json" -o none
  wait_ready

  FQDN=$(az containerapp show -n "$NEW" -g "$RG" --query properties.configuration.ingress.fqdn -o tsv)
  IP=$(az containerapp env show -n "$NEW_ENV" -g "$RG" --query properties.staticIp -o tsv)
  VERIF=$(az containerapp show -n "$NEW" -g "$RG" --query properties.customDomainVerificationId -o tsv)

  echo "==> 3/3 Testando o endereço provisório (o primeiro acesso acorda o app)"
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 60 "https://$FQDN/login" || true)
  echo "   https://$FQDN/login -> HTTP $code (200 = ok)"

  cat <<MSG

======================================================================
App novo no ar: https://$FQDN

Agora, na GoDaddy (DNS de maiscuidados.app), EDITE estes registros:
  CNAME  www        ->  $FQDN
  A      @          ->  $IP
  TXT    asuid.www  ->  $VERIF
  TXT    asuid      ->  $VERIF
(TTL: 600 ou o menor disponível)

No GitHub, em .github/workflows/deploy.yml, troque a linha:
  CONTAINER_APP: maiscuidados
por:
  CONTAINER_APP: $NEW

Depois de 5-10 minutos, rode:  bash infra/azure-move-eastus.sh dominio
======================================================================
MSG
}

dominio() {
  FQDN=$(az containerapp show -n "$NEW" -g "$RG" --query properties.configuration.ingress.fqdn -o tsv)
  echo "==> Conferindo o DNS"
  echo "   www -> $(dig +short CNAME "$WWW" | head -1)  (esperado: $FQDN.)"
  echo "   @   -> $(dig +short A "$ROOT" | head -1)"

  echo "==> Tirando os domínios do app antigo"
  for h in "$WWW" "$ROOT"; do
    az containerapp hostname delete -n "$OLD" -g "$RG" --hostname "$h" --yes -o none 2>/dev/null || true
  done

  echo "==> Ligando $WWW ao app novo (certificado gratuito, leva alguns minutos)"
  az containerapp hostname add -n "$NEW" -g "$RG" --hostname "$WWW" -o none 2>/dev/null || true
  az containerapp hostname bind -n "$NEW" -g "$RG" --hostname "$WWW" \
    --environment "$NEW_ENV" --validation-method CNAME -o none

  echo "==> Ligando $ROOT ao app novo"
  az containerapp hostname add -n "$NEW" -g "$RG" --hostname "$ROOT" -o none 2>/dev/null || true
  az containerapp hostname bind -n "$NEW" -g "$RG" --hostname "$ROOT" \
    --environment "$NEW_ENV" --validation-method HTTP -o none || \
    echo "   (o domínio sem www falhou; o www continua funcionando. Me mande a mensagem acima.)"

  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 60 "https://$WWW/login" || true)
  echo "==> https://$WWW/login -> HTTP $code (200 = ok)"
  echo "Teste o app no celular por alguns dias. Tudo certo? Rode: bash infra/azure-move-eastus.sh limpar"
}

limpar() {
  echo "Isto APAGA o app e o ambiente de São Paulo ($OLD, $OLD_ENV)."
  read -r -p "Digite APAGAR para confirmar: " ok
  [ "$ok" = "APAGAR" ] || { echo "Cancelado."; exit 0; }
  az containerapp delete -n "$OLD" -g "$RG" --yes -o none
  az containerapp env delete -n "$OLD_ENV" -g "$RG" --yes -o none
  echo "Pronto. Só o app do East US ($NEW) continua."
}

case "${1:-}" in
  copiar) copiar ;;
  dominio) dominio ;;
  limpar) limpar ;;
  *) echo "Use: bash infra/azure-move-eastus.sh copiar | dominio | limpar"; exit 1 ;;
esac
