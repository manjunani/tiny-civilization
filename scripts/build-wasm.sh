#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"

cargo build -p civ-wasm --profile wasm --target wasm32-unknown-unknown --locked

mkdir -p web/public
cp target/wasm32-unknown-unknown/wasm/civ_wasm.wasm web/public/civ.wasm

bytes=$(wc -c < web/public/civ.wasm | tr -d ' ')
echo "web/public/civ.wasm: ${bytes} bytes"
