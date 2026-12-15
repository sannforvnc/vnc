set -eu
Xvfb :55 -screen 0 "${1}x$(( $2 + 25 ))x24" -nolisten tcp &
read -r key
printf "%s\n" "$key" >/tmp/key
cat >/tmp/game.jar
sleep .5
x11vnc -display :55 -localhost -rfbport 5900 -passwdfile /tmp/key -forever -shared -add_keysyms -clear_keys -noscr -noxdamage -threads -defer 5 -wait 3 -nonap -sb 0 -quiet &
websockify --heartbeat=25 127.0.0.1:6080 127.0.0.1:5900 &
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
