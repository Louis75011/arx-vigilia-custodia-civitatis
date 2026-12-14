#!/usr/bin/env bash
# Contrôle de syntaxe de chaque script (node --check). Usage : bash outils/syntaxe.sh
cd "$(dirname "$0")/.." || exit 1
NODE="$HOME/.nvm/versions/node/v22.12.0/bin/node"
[ -x "$NODE" ] || NODE=node
status=0
for f in js/*.js sw.js outils/*.mjs; do
  [ -e "$f" ] || continue
  if "$NODE" --check "$f" 2>/tmp/vigilia_check.txt; then echo "ok   $f"; else echo "ECHEC $f"; cat /tmp/vigilia_check.txt; status=1; fi
done
exit $status
