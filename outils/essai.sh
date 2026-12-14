#!/usr/bin/env bash
# Lance un script node des outils avec le bon node. Usage : bash outils/essai.sh essai_moteur.mjs [arguments]
cd "$(dirname "$0")/.." || exit 1
NODE="$HOME/.nvm/versions/node/v22.12.0/bin/node"
[ -x "$NODE" ] || NODE=node
script="$1"; shift
exec "$NODE" "outils/$script" "$@"
