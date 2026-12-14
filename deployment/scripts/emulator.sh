#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
rev=eb4ac87e9a0b212ba701691eb67ee4892b2b1173
if curl -fsSL --retry 2 --connect-timeout 15 "https://codeload.github.com/hex007/freej2me/zip/$rev" -o "$work/src.zip"; then
  echo "2b335b47f9bebe9bd73495569dd6d763b5f32f82e9becb9eb4ee1d595f944710  $work/src.zip" | sha256sum -c -
  unzip -q "$work/src.zip" -d "$work"
else
  echo 'Unduhan arsip FreeJ2ME gagal; mencoba GitHub melalui git.' >&2
  git clone --no-checkout https://github.com/hex007/freej2me.git "$work/freej2me-$rev"
  git -C "$work/freej2me-$rev" checkout --detach "$rev"
  [[ $(git -C "$work/freej2me-$rev" rev-parse HEAD) == "$rev" ]]
fi
ant -f "$work/freej2me-$rev/build.xml"
install -m644 "$work/freej2me-$rev/build/freej2me.jar" freej2me.jar
docker build -t zetavnc .
