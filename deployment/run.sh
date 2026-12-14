set -eu
Xvfb :55 -screen 0 "${1}x$(( $2 + 25 ))x24" -nolisten tcp &
read -r key
printf "%s\n" "$key" >/tmp/key
cat >/tmp/game.jar
sleep .5
x11vnc -display :55 -localhost -rfbport 5900 -passwdfile /tmp/key -forever -shared -clear_keys -noxdamage -quiet &
websockify 127.0.0.1:6080 127.0.0.1:5900 &
exec java -Xmx192m -jar /opt/freej2me.jar file:///tmp/game.jar "$1" "$2" 1
