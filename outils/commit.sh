#!/usr/bin/env bash
# Commit as Louis Rouanet with the Claude trailer. Usage: bash outils/commit.sh "message"
cd "$(dirname "$0")/.." || exit 1
git add -A
git -c user.name="Louis Rouanet" -c user.email="77019144+Louis75011@users.noreply.github.com" commit -q -m "$1

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>" && git log --oneline | head -3
