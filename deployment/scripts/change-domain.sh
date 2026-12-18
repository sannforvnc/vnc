#!/usr/bin/env bash
set +x
set -Eeuo pipefail
umask 022
input_key=${SMTP2GO_API_KEY:-}
unset SMTP2GO_API_KEY
fail(){ echo "$*" >&2; exit 1; }
[[ $EUID == 0 ]] || fail 'Jalankan dengan sudo.'
cd /opt/zetavnc
days=30 dry=0 yes=0 force=0 proxy=0 rollback='' cert='' priv='' ca='' release=''
web='' admin='' old='' old_admin='' vnc='' email=''
while (($#)); do
  case "$1" in
    --dry-run) dry=1;;
    --yes) yes=1;;
    --force) force=1;;
    --proxied) proxy=1;;
    --new-web) web=$2; shift;;
    --new-admin) admin=$2; shift;;
    --old-web) old=$2; shift;;
    --old-admin) old_admin=$2; shift;;
    --keep-vnc) vnc=$2; shift;;
    --notice-days) days=$2; shift;;
    --certbot-email) email=$2; shift;;
    --origin-cert) cert=$2; shift;;
    --origin-key) priv=$2; shift;;
    --origin-ca) ca=$2; shift;;
    --smtp2go-key-file) input_key=$(<"$2"); [[ -n $input_key ]] || fail 'File kunci kosong'; shift;;
    --release) release=$2; shift;;
    --rollback) rollback=$2; shift;;
    *) fail 'Opsi tidak dikenal. Jangan masukkan API key sebagai argumen.';;
  esac
  shift
done
for tool in git runuser flock nginx systemctl curl node npm psql openssl tar pg_dump pg_restore; do command -v "$tool" >/dev/null || fail "Pasang $tool"; done
node -e 'process.exit(Number(process.versions.node.split(".")[0])<24?1:0)' || fail 'Perlu Node 24'
site=/etc/nginx/sites-available/zetavnc
notice=/var/www/zetavnc-move/notice.html
base=/var/backups/zetavnc
[[ -f .env && ! -L .env && -f $site && $site -ef /etc/nginx/sites-enabled/zetavnc && -f /etc/systemd/system/zetavnc.service ]] || fail 'Periksa instalasi .env, vhost aktif dan unit zetavnc.'
! grep -Eq '^[[:space:]]*(export[[:space:]]+)?(DATABASE_URL|PGDATABASE|PGHOST|PGPORT|PGUSER)[[:space:]]*=' .env || fail 'Database khusus; migrasi manual diperlukan.'
sql(){ runuser -u zetavnc -- psql -XAtq -v ON_ERROR_STOP=1 -h /var/run/postgresql -d zetavnc "$@"; }
if [[ -n $rollback ]]; then
  [[ $rollback =~ ^[0-9]{8}T[0-9]{6}Z$ && -f $base/domain-$rollback/ready ]] || fail 'Backup tidak ditemukan'
  backup=$base/domain-$rollback
  if ((dry)); then echo "Simulasi rollback $backup"; exit; fi
else
  [[ $days =~ ^(0|[1-9][0-9]{0,3})$ ]] || fail 'notice-days tidak valid'
  [[ $email =~ ^[a-zA-Z0-9._+-]+@[a-zA-Z0-9.-]+$ ]] || fail 'Isi --certbot-email'
  if [[ -n $cert$priv$ca ]]; then
    for path in "$cert" "$priv" "$ca"; do [[ $path =~ ^/[a-zA-Z0-9_./-]+$ && -f $path ]] || fail 'Berikan --origin-cert, --origin-key dan --origin-ca'; done
  else command -v certbot >/dev/null || fail 'Pasang certbot dan python3-certbot-nginx'; fi
  cf_config=$(node --input-type=module - "$web" "$admin" "$old" "$old_admin" "$vnc" "$proxy" <<'JS'
import {parseEnv} from 'node:util'
import {readFileSync} from 'node:fs'
import {networkInterfaces} from 'node:os'
import {resolve4,resolve6} from 'node:dns/promises'
import {BlockList,isIP,isIPv6} from 'node:net'
import {execFileSync} from 'node:child_process'
const [web,admin,old,oldAdmin,vnc,proxy]=process.argv.slice(2)
const hosts=[web,admin,old,oldAdmin,vnc], env=parseEnv(readFileSync('.env','utf8'))
if(new Set(hosts).size!==5||hosts.some(h=>h.length>253||!/^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(h)))throw Error('Lima hostname berbeda wajib diisi')
if(![admin,oldAdmin].includes(env.ADMIN_HOST)||env.VNC_PUBLIC_HOST&&env.VNC_PUBLIC_HOST!==vnc||env.PUBLIC_URL&&!['https://'+web,'https://'+old].includes(env.PUBLIC_URL))throw Error('Host .env berbeda. VNC tidak diubah.')
const nets=new BlockList()
if(proxy==='1')for(const family of [4,6]){
 const r=await fetch('https://www.cloudflare.com/ips-v'+family,{signal:AbortSignal.timeout(10000)})
 if(!r.ok)throw Error('Daftar Cloudflare gagal')
 for(const row of (await r.text()).trim().split(/\s+/)){
 const [ip,bits]=row.split('/')
 if(!/^[a-f0-9.:]+\/\d+$/.test(row)||+bits<(family===4?8:19))throw Error('CIDR tidak valid')
 console.log('set_real_ip_from '+row+';')
 nets.addSubnet(ip,+bits,family===4?'ipv4':'ipv6')
 }
}else for(const nic of Object.values(networkInterfaces()).flat())if(!nic.internal)nets.addAddress(nic.address,nic.family.toLowerCase())
const absent=e=>{if(e.code==='ENODATA')return [];throw e}
const resolved=[]
for(const host of [web,admin]){
 const ips=[...await resolve4(host).catch(absent),...await resolve6(host).catch(absent)]
 if(!ips.length)throw Error('DNS kosong: '+host)
 resolved.push({host,ips})
}
// A public address behind NAT need not be assigned to a local interface.
// Compare with the IPv4 address observed by independent HTTPS services; do not
// trust proxy variables, and never use this fallback for unmatched IPv6.
if(proxy!=='1'&&resolved.some(({ips})=>ips.some(ip=>isIP(ip)===4&&!nets.check(ip,'ipv4')))){
 const observed=[]
 for(const url of ['https://api.ipify.org','https://ipv4.icanhazip.com']){
  try{
   const ip=execFileSync('curl',['-q','-4','--noproxy','*','--proto','=https','--connect-timeout','4','--max-time','8','--fail','--silent','--show-error','--max-filesize','64',url],{encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:9000,env:{PATH:process.env.PATH}}).trim()
   if(isIP(ip)===4)observed.push(ip)
  }catch{}
 }
 if(!observed.length)throw Error('IP publik NAT tidak dapat diperiksa. Periksa koneksi keluar HTTPS, lalu coba lagi.')
 if(new Set(observed).size!==1)throw Error('Layanan pemeriksa IP publik memberikan hasil berbeda. Periksa NAT dan DNS.')
 nets.addAddress(observed[0],'ipv4')
 console.error('IP publik IPv4 diperiksa untuk NAT:',observed[0])
}
for(const {host,ips} of resolved){
 const wrong=ips.filter(ip=>!nets.check(ip,isIPv6(ip)?'ipv6':'ipv4'))
 if(wrong.length)throw Error('DNS '+host+' tidak cocok dengan IP server: '+wrong.join(', ')+'; periksa A/AAAA dan status proxy Cloudflare.')
}
console.error('DNS OK:',web,admin,'· VNC dipertahankan:',vnc)
JS
  )
  nginx -t
  sql -c 'select count(*) as active from emulator_instances where ended is null' | sed 's/^/Sesi aktif: /'
  if ((dry)); then echo 'Simulasi selesai. Backup, konfigurasi, sertifikat, build dan restart belum dilakukan.'; exit; fi
fi
if ((!yes)); then read -rp 'Lanjutkan saat tidak ada sesi aktif? [y/N] ' answer </dev/tty; [[ $answer == [Yy] ]] || exit 1; fi
exec 9>.git/zetavnc-update.lock
flock -n 9 || fail 'Pembaruan lain sedang berlangsung.'
grep -qF 'pg_advisory_xact_lock(8123)' backend/src/runtime.js || fail 'Backend tidak mendukung kunci sesi.'
coproc GATE { sql; }
gate_pid=$GATE_PID
exec {gate_in}>&"${GATE[1]}" {gate_out}<&"${GATE[0]}"
gate(){
 printf '%s\n' 'select pg_try_advisory_lock(8123);' 'select count(*) from emulator_instances where ended is null;' >&"$gate_in"
 read -rt 10 locked <&"$gate_out" && [[ $locked == t ]] || fail 'Pembuatan sesi berlangsung atau database tidak siap.'
 read -rt 10 active <&"$gate_out" && [[ $active == 0 ]] || fail 'Masih ada sesi VNC/AFK aktif. Tunggu dan jalankan ulang.'
}
live=$PWD
stage=''
armed=0
restore(){
  cd "$live"
  if [[ -f $backup/installed && $(git rev-parse HEAD) != "$(<"$backup/revision")" ]]; then
    [[ $(git rev-parse HEAD) == "$(<"$backup/installed")" && -z $(git status --porcelain --untracked-files=no) ]] ||
      fail 'Checkout sudah berubah sejak backup. Periksa revisi sebelum memulihkan.'
    # Do not reset or force-update any branch on rollback.
    git switch --detach "$(<"$backup/revision")"
    echo 'Checkout pada revisi sebelumnya (detached). Gunakan --release untuk mencoba lagi.'
  fi
  if [[ -d $backup/node_modules ]]; then
    rm -rf node_modules
    cp -a "$backup/node_modules" .
  fi
  echo "Memulihkan $backup"
  install -m640 -o root -g zetavnc "$backup/.env" .env
  cp -a "$backup/zetavnc" "$site"
  cp -a "$backup/units/." /etc/systemd/system/
  if [[ -f $backup/cloudflare.conf ]]; then cp -a "$backup/cloudflare.conf" /etc/nginx/zetavnc-edge/http/; fi
  if [[ -f $backup/notice.html ]]; then cp -a "$backup/notice.html" "$notice"; else rm -f "$notice"; fi
  for folder in frontend admin; do
    if [[ -d $backup/$folder ]]; then rm -rf "$folder/dist"; cp -a "$backup/$folder" "$folder/dist"; fi
  done
  if [[ -s $backup/key.sql ]]; then sql <"$backup/key.sql" >/dev/null; fi
  nginx -t
  systemctl daemon-reload
  systemctl restart zetavnc
  systemctl reload nginx
}
finish(){
  local rc=$?
  trap - EXIT INT TERM
  cd "$live"
  if [[ -n $stage ]]; then rm -rf "$stage"; fi
  if ((armed)); then
    echo 'Update gagal. Konfigurasi, aset dan kunci dipulihkan; migrasi database aditif dipertahankan.' >&2
    restore
  fi
  exec {gate_in}>&-
  kill "$gate_pid" 2>/dev/null || true
  exit "$rc"
}
trap finish EXIT
trap 'exit 1' INT TERM
gate
if [[ -n $rollback ]]; then restore; exit; fi
if [[ -n $release ]]; then
  [[ $release =~ ^[0-9a-f]{40}$ && $(git remote get-url origin) == https://github.com/sannforvnc/vnc.git && -z $(git status --porcelain --untracked-files=no) ]] || fail 'Periksa origin, revisi dan perubahan lokal.'
  git fetch --no-tags origin coderabbit/fix-package-activation/6ac1678d
  git merge-base --is-ancestor "$release" FETCH_HEAD
  git merge-base --is-ancestor HEAD "$release"
fi
backup=$base/domain-$(date -u +%Y%m%dT%H%M%SZ)
install -d -m700 "$base"
mkdir -m700 "$backup"
mkdir "$backup/units"
cp -a .env "$site" "$backup/"
cp -a /etc/systemd/system/zetavnc* "$backup/units/"
edge_file=/etc/nginx/zetavnc-edge/http/cloudflare.conf
if [[ -f $edge_file ]]; then cp -a "$edge_file" "$backup/"; fi
if [[ -f $notice ]]; then cp -a "$notice" "$backup/"; fi
for folder in frontend admin; do if [[ -d $folder/dist ]]; then cp -a "$folder/dist" "$backup/$folder"; fi; done
git rev-parse HEAD >"$backup/revision"
echo "Backup: $backup"
runuser -u zetavnc -- env PGDATABASE=zetavnc PGHOST=/var/run/postgresql PGUSER=zetavnc deployment/scripts/backup.sh
# Build in a separate directory, leaving live dependencies usable during preflight.
stage=$(mktemp -d /opt/.zeta-domain.XXXXXXXX)
chmod 755 "$stage"
if [[ -n $release ]]; then
  git archive "$release" | tar -xf - -C "$stage"
else
  cp -a backend frontend admin database deployment package*.json "$stage/"
  rm -rf "$stage/frontend/dist" "$stage/admin/dist"
fi
install -m640 -o root -g zetavnc .env "$stage/.env"
cd "$stage"
source deployment/scripts/portal-common.sh
bash deployment/scripts/cloud-key.sh
configure_portal "$web" "$admin" "$old" "$old_admin" "$force" "$vnc"
npm ci
runuser -u zetavnc -- npm run db
sql -c "select 'update email_settings set api_key='||quote_nullable(api_key::text)||';' from email_settings" >"$backup/key.sql"
touch "$backup/ready"
armed=1
mail_key
build_portal
if [[ -s $edge_file ]] && ! grep -Fq '127.0.0.1 1;' "$edge_file"; then
  sed -i 's/geo $realip_remote_addr $zeta_cf { default 0;/geo $realip_remote_addr $zeta_cf { default 0; 127.0.0.1 1; ::1 1;/' "$edge_file"
fi
if [[ -z $cert ]]; then
  # Keep existing TLS vhosts available during the ACME challenge.
  if ! grep -Fq "server_name $web $admin;" "$site"; then
    printf '\nserver { listen 80; server_name %s %s; }\n' "$web" "$admin" >>"$site"
  fi
  nginx -t
  certbot certonly --nginx -n --agree-tos --keep-until-expiring --cert-name "$web" -m "$email" -d "$web" -d "$admin"
  cert=/etc/letsencrypt/live/$web/fullchain.pem
  priv=/etc/letsencrypt/live/$web/privkey.pem
fi
install -d -m755 /var/www/zetavnc-move
if [[ -s /etc/nginx/zetavnc-edge/site/cloudflare.conf ]]; then cf_config=''; fi
ZETA_CF_REALIP="$cf_config" node deployment/scripts/portal-config.mjs vhost "$web" "$admin" "$old" "$old_admin" "$vnc" "$cert" "$priv" "$days" "$backup" >"$site"
chmod 644 "$site" "$notice"
nginx -t
gate
cd "$live"
if [[ -n $release ]]; then
  echo "$release" >"$backup/installed"
  git merge --ff-only "$release"
fi
if [[ -d node_modules ]]; then mv node_modules "$backup/"; fi
mv "$stage/node_modules" .
for folder in frontend admin; do
  rm -rf "$folder/dist"
  mv "$stage/$folder/dist" "$folder/"
done
install -m640 -o root -g zetavnc "$stage/.env" .env
systemctl restart zetavnc
systemctl reload nginx
probe=(curl -qsS --noproxy '*' --connect-timeout 3 --max-time 10 --retry 5 --retry-connrefused)
if [[ -n $ca ]]; then probe+=(--cacert "$ca"); fi
for host in "$web" "$admin"; do
  ready=0
  for delay in {1..30}; do
    [[ $("${probe[@]}" --resolve "$host:80:127.0.0.1" -o /dev/null -w '%{http_code}' "http://$host/") == 301 ]] && { ready=1; break; }
    sleep .2
  done
  ((ready)) || fail "Redirect HTTP gagal: $host"
  "${probe[@]}" -f --resolve "$host:443:127.0.0.1" "https://$host/api/health" | grep '"ok":1' >/dev/null
  "${probe[@]}" -f --resolve "$host:443:127.0.0.1" "https://$host/login" | grep 'id="root"' >/dev/null
done
# A probe ends immediately after 101. Some curl versions report 52 on that EOF.
rc=0
headers=$("${probe[@]}" --http1.1 --resolve "$web:443:127.0.0.1" -D - -o /dev/null -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' -H "Sec-WebSocket-Key: $(openssl rand -base64 16)" "https://$web/vnc/health" 2>/dev/null) || rc=$?
[[ ($rc == 0 || $rc == 52) && $headers == 'HTTP/1.1 101 '* && ${headers,,} == *sec-websocket-accept:* ]] || fail 'Upgrade WebSocket gagal'
bash deployment/scripts/publish-worker-release.sh
armed=0
echo "Selesai: https://$web · https://$admin/login · backup $backup"
summary
