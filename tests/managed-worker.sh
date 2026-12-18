#!/bin/bash
# Only run the inner harness in a disposable container without network or host mounts.
set -euo pipefail
if [[ ${1:-} != --fixture ]]; then
  for image in ubuntu:22.04 ubuntu:24.04 debian:12; do
    docker image inspect "$image" >/dev/null 2>&1 || docker pull "$image"
    tar -cf - tests/managed-worker.sh deployment/scripts/worker-{managed,gateway,install}.sh |
      docker run --rm -i --network none "$image" bash -c 'tar -xf -; bash tests/managed-worker.sh --fixture'
  done
  exit
fi
[[ -f /.dockerenv && ! -d /opt/zetavnc-worker ]]
source /etc/os-release
echo "Fixture $ID $VERSION_ID"
sed -i "s|^export PATH=|export PATH=/usr/local/bin:|" deployment/scripts/worker-managed.sh
base=/opt/zetavnc-worker
mkdir -p /run/lock /etc/nginx/conf.d /usr/local/libexec "$base"/{deployment/scripts,deployment/worker,scripts,game} /etc/systemd/system
cp deployment/scripts/worker-install.sh /usr/local/libexec/zeta-install
cp deployment/scripts/worker-gateway.sh "$base/deployment/scripts"
ln -s /bin/true /usr/local/libexec/zeta-egress
touch "$base"/deployment/worker/zetavnc-worker{,-update}.service "$base"/deployment/worker/zetavnc-worker-update.timer
for file in deployment/scripts/{emulator,setup-egress}.sh game/build.sh scripts/bench-region.sh; do
  printf '#!/bin/bash\nexit 0\n' > "$base/$file"
  chmod +x "$base/$file"
done
cat > /usr/local/bin/fixture <<'SH'
#!/bin/bash
case ${0##*/} in
 openssl) printf "%064d" 3;;
 timedatectl) echo yes;;
 getent) [[ $FAIL != DNS ]];;
 ss) if [[ $FAIL == PORT || $* == *22 ]]; then echo LISTEN; fi;;
 docker) [[ $FAIL != DOCKER ]] || exit 1; if [[ $1 == run ]]; then echo 12001; fi;;
 systemctl) [[ $1 != is-active ]];;
 git) if [[ $* == *get-url* ]]; then echo https://github.com/sannforvnc/vnc.git; fi;;
esac
SH
chmod +x /usr/local/bin/fixture
for cmd in openssl timedatectl getent ss docker git npm node certbot ufw systemctl nginx apt-get useradd; do ln -s fixture "/usr/local/bin/$cmd"; done
# Stub is-active only for the installer's check of an already running worker.
sed -i 's/\[\[ $1 != is-active \]\]/[[ $1 != is-active || -f \/etc\/nginx\/conf.d\/zetavnc-view.conf ]]/' /usr/local/bin/fixture
run(){
 printf '%s\n' install https://admin.example.org 12345678-1234-1234-1234-123456789abc r.example.org https://www.example.org 22 "$(printf '%064d' 1)" 1 0 0 1 |
  FAIL="$1" bash deployment/scripts/worker-managed.sh
}
for issue in DNS PORT DOCKER; do
 if run "$issue"; then exit 1; fi
 [[ ! -f /etc/zetavnc-worker.env ]]
done
run ok
sha256sum /etc/zetavnc-worker.env >/tmp/before
printf 'registry.example.org/zeta@sha256:%064d\n' 5 >/etc/zetavnc-worker.image
run ok
grep -qx GAME_NETWORK=restricted /etc/zetavnc-worker.env
sha256sum -c /tmp/before
[[ $(stat -c %a /etc/zetavnc-worker.env) == 600 ]]
