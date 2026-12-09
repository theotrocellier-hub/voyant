#!/bin/sh
# Télécharge le fichier signalsets/v3/default.json de chaque dépôt public d'OBDb (github.com/OBDb, CC BY-SA 4.0)
# dans $1/makes (dépôts de marque) et $1/models (dépôts de modèle). Nécessite gh (GitHub CLI) et curl.
set -e
D="$1"; [ -n "$D" ] || { echo "usage : $0 <dossier>"; exit 1; }
mkdir -p "$D/makes" "$D/models"
gh api --paginate 'orgs/OBDb/repos?per_page=100&type=public' -q '.[].name' | grep -v '^\.' | grep -v 'obdb\.community' | grep -v '^vscode-' | grep -vx 'SAEJ1979' > "$D/depots.txt"
while read -r n; do
  case "$n" in
    Alfa-Romeo|Aston-Martin|Land-Rover|Mercedes-Benz|Rolls-Royce) dest=makes;;
    *-*) dest=models;;
    *) dest=makes;;
  esac
  curl -sf -o "$D/$dest/$n.json" "https://raw.githubusercontent.com/OBDb/$n/main/signalsets/v3/default.json" || echo "absent : $n"
done < "$D/depots.txt"
