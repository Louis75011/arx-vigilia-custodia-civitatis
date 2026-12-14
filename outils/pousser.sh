#!/usr/bin/env bash
# Pushes the main branch (login shell needed for the ssh agent). Usage: bash -lc 'bash outils/pousser.sh'
cd "$(dirname "$0")/.." || exit 1
git remote -v
git push -u origin main 2>&1 | tail -8
