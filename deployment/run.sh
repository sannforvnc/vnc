set -eu
umask 077
read -r key
printf "%s\n" "$key" | tigervncpasswd -f > /tmp/vncpass
cat >/tmp/game.jar
unix=()
if [[ -d /rfb ]]; then unix=(-rfbunixpath /rfb/sock -rfbunixmode 0666); fi
Xtigervnc :55 -geometry "${1}x$(( $2 + 25 ))" -depth 16 -localhost -SecurityTypes VncAuth -PasswordFile /tmp/vncpass -AlwaysShared -rfbport 5900 -nolisten tcp -FrameRate 60 "${unix[@]}" &
sleep .5
# Keep X, VNC and the RMS volume alive during a supervised JVM restart.
window=$SECONDS
count=0
while true; do
  java -Xmx192m -jar /opt/freej2me.jar file:///tmp/game.jar "$1" "$2" 1 && exit 0 || code=$?
  [[ $code == 75 ]] || exit "$code"
  if (( SECONDS - window >= 3600 )); then window=$SECONDS; count=0; fi
  (( ++count <= 3 )) || exit 75
  sleep 1
done
