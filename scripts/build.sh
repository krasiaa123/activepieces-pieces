#!/usr/bin/env bash
# Builds, lints, tests and packs one piece: scripts/build.sh azure-dns
# Pieces are built inside a checkout of Activepieces, pinned so that builds are repeatable.
set -euo pipefail

AP_COMMIT=21950f9dd42abbf1123103c0cf89c892bc5e8b26
AP_REPO=https://github.com/activepieces/activepieces.git
PIECE=${1:?Usage: scripts/build.sh <piece folder under packages/>}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
AP=$ROOT/.build/activepieces
SRC=$ROOT/packages/$PIECE
DEST=$AP/packages/pieces/community/$PIECE

[ -f "$SRC/package.json" ] || { echo "No piece at packages/$PIECE" >&2; exit 1; }
command -v bun >/dev/null || { echo "bun is required: https://bun.sh" >&2; exit 1; }

if [ ! -f "$AP/.ready" ]; then
  rm -rf "$AP"
  git init -q "$AP"
  git -C "$AP" remote add origin "$AP_REPO"
  git -C "$AP" sparse-checkout set --no-cone '/*' '!/*/' /packages/cli/ /packages/core/ \
    /packages/pieces/framework/ /packages/pieces/common/ /tools/
  git -C "$AP" fetch -q --depth 1 --filter=blob:none origin "$AP_COMMIT"
  git -C "$AP" checkout -q FETCH_HEAD
  # The lockfile covers the whole monorepo, which is not checked out here.
  rm -f "$AP/bun.lock"
  touch "$AP/.ready"
fi

rm -rf "$DEST"
mkdir -p "$DEST"
(cd "$SRC" && tar cf - --exclude node_modules --exclude dist .) | tar xf - -C "$DEST"

node - "$AP" "$PIECE" <<'JS'
const fs = require('fs');
const [ap, piece] = process.argv.slice(2);
const edit = (file, change) => {
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  change(json);
  fs.writeFileSync(file, JSON.stringify(json, null, 2) + '\n');
};
edit(`${ap}/package.json`, (json) => {
  json.workspaces = ['packages/cli', 'packages/core/*', 'packages/pieces/framework', 'packages/pieces/common', `packages/pieces/community/${piece}`];
});
edit(`${ap}/tsconfig.base.json`, (json) => {
  json.compilerOptions.paths[`@activepieces/piece-${piece}`] = [`packages/pieces/community/${piece}/src/index.ts`];
});
edit(`${ap}/packages/pieces/community/${piece}/package.json`, (json) => {
  json.name = `@activepieces/piece-${piece}`;
});
JS

cd "$AP"
export TURBO_TELEMETRY_DISABLED=1 AP_TELEMETRY_ENABLED=false
bun install --ignore-scripts
npx turbo run build lint test --filter="@activepieces/piece-$PIECE"
npm run cli -- pieces generate-translation-file "$PIECE"
npm run build-piece "$PIECE"

OUT=$ROOT/dist
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT
mkdir -p "$OUT"
tar xzf "$DEST"/dist/*.tgz -C "$STAGE"
[ -f "$SRC/README.md" ] && cp "$SRC/README.md" "$STAGE/package/"
cp "$ROOT/LICENSE" "$STAGE/package/"
node - "$SRC/package.json" "$STAGE/package/package.json" <<'JS'
const fs = require('fs');
const [source, target] = process.argv.slice(2);
const { name, license, description, keywords } = JSON.parse(fs.readFileSync(source, 'utf8'));
const json = JSON.parse(fs.readFileSync(target, 'utf8'));
fs.writeFileSync(target, JSON.stringify({ ...json, name, license, description, keywords }, null, 2) + '\n');
JS
cd "$OUT"
npm pack "$STAGE/package"
