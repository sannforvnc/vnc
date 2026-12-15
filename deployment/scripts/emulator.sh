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
# Apply only after upstream verification. Checked exceptions do not change JVM descriptors.
io="$work/freej2me-$rev/src/javax/microedition/io"
src="$work/freej2me-$rev/src"
sed -i "s/\\r$//" "$src"/javax/microedition/lcdui/{TextBox,Form,Displayable,Display}.java "$src"/org/recompile/{freej2me/FreeJ2ME,mobile/PlatformGraphics}.java
(cd "$src" && GIT_DIR=/dev/null git apply --no-index -) < freej2me/input.patch
cp freej2me/lcdui/*.java "$src/javax/microedition/lcdui/"
cp freej2me/*.java "$io/"
sed -i -E 's/\);[[:space:]]*$/) throws java.io.IOException;/' "$io"/{Connection,InputConnection,OutputConnection,SocketConnection}.java
sed -i -E '/ (getDate|getExpiration|getLastModified|getHeaderField[A-Za-z]*|getResponse[A-Za-z]+|setRequest[A-Za-z]+)\(/s/\);[[:space:]]*$/) throws java.io.IOException;/' "$io/HttpConnection.java"
# Ubuntu workers can also have a newer default JDK than the Java 17 container.
jdk17="/usr/lib/jvm/java-17-openjdk-$(dpkg --print-architecture)"
if [[ -x $jdk17/bin/javac ]]; then export JAVA_HOME="$jdk17"; fi
ant -f "$work/freej2me-$rev/build.xml"
install -m644 "$work/freej2me-$rev/build/freej2me.jar" freej2me.jar
if [[ ${1:-} != --jar-only ]]; then docker build -t zetavnc .; fi
