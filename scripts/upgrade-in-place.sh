#!/bin/bash
set -euo pipefail
[[ $EUID == 0 ]] || { echo "Gunakan sudo"; exit 1; }
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
umask 077
exec python3 -I - "$@" <<'PY'
import datetime, fcntl, hashlib, json, os, re, secrets, shutil, signal, socket, subprocess, sys, tempfile
from pathlib import Path
from urllib.parse import urlsplit

ASSET='914197560'
SHA='1e671046e226100c964b247cba83ca648752069b5125ed60143c2a3066947bf1'
WEB='zetavnc.zeetasi.cloud'
ADMIN='admin.zeetasi.cloud'
ROOT=Path('/opt/zeta-rust')
CONF=Path('/etc/zeta-rust')
STATE=Path('/var/lib/zeta-upgrade')
UNIT='zeta-inplace.service'
def log(msg):
    print(msg,flush=True)
def need(ok,msg):
    if not ok: raise RuntimeError(msg)
def run(*cmd, timeout=120, **kw):
    try:
        return subprocess.check_output(cmd,stderr=subprocess.DEVNULL,timeout=timeout,**kw).decode().strip()
    except (OSError,subprocess.SubprocessError):
        raise RuntimeError('Gagal: '+str(cmd[0])+' '+(cmd[1] if cmd[0]=='systemctl' else '')) from None
def good(*cmd):
    try:
        run(*cmd)
        return True
    except RuntimeError:
        return False
def one(values,msg):
    items=list(values)
    need(len(items)==1,msg)
    return items[0]
def env_entries(text):
    # EnvironmentFile is data, never shell code. Keep spans for exact edits and rollback.
    assignment=re.compile(r'[ \t]*(export[ \t]+)?([A-Za-z_][A-Za-z0-9_]*)[ \t]*=[ \t]*')
    pos=1 if text.startswith('\ufeff') else 0
    while pos<len(text):
        start=pos
        match=assignment.match(text,pos)
        if not match:
            end=text.find('\n',pos)
            pos=len(text) if end<0 else end+1
            continue
        pos=match.end()
        quote=''
        plain=False
        value=[]
        trim=0
        while pos<len(text):
            c=text[pos]
            pos+=1
            if c=='\r' and text[pos:pos+1]=='\n':
                c='\n'
                pos+=1
            if c=='\n' and not quote:
                break
            if c==quote:
                quote=''
            elif not plain and not quote and c in "\"'":
                quote=c
            elif c=='\\' and quote!="'":
                if not quote: plain=True
                nxt=text[pos:pos+1]
                if nxt=='\n':
                    pos+=1
                elif text[pos:pos+2]=='\r\n':
                    pos+=2
                elif nxt and (not quote or nxt in '\\\x22$\x60'):
                    value.append(nxt)
                    pos+=1
                else:
                    value.append(c)
                trim=len(value)
            elif quote or plain or c not in ' \t':
                value.append(c)
                if not quote: plain=True
                if quote or c not in ' \t\r': trim=len(value)
        key=match[2]
        need(not quote,f'Kutip .env belum ditutup: {key} (baris {text.count(chr(10),0,start)+1})')
        yield key,''.join(value[:trim]),start,pos,bool(match[1])

def parse(text):
    env={}
    exported={}
    for key,value,_,_,has_export in env_entries(text):
        (exported if has_export else env)[key]=value
    # Later systemd assignments win. Preserve support for export-only legacy keys.
    return exported | env

def remove_env(text,keys):
    parts=[]
    cursor=0
    for key,_,start,end,_ in env_entries(text):
        if key in keys:
            parts.append(text[cursor:start])
            cursor=end
    return ''.join(parts)+text[cursor:]

def show(unit,key):
    return run('systemctl','show',unit,'-p',key,'--value')
def sql(s,stmt):
    return run('runuser','-u',s['user'],'--','psql','-XAtq','-v','ON_ERROR_STOP=1','-h','/var/run/postgresql','-d',s['db'],'-c',stmt)
def route(text,old,new):
    text=re.sub(r'(?ms)^ *# zeta-player 331[78]\n.*?^ *# end zeta-player\n','',text)
    need(len(re.findall(r'location\s+/\s*\{',text))==1,'Location utama ambigu')
    need(not re.search(r'location\s+[^\n{]*/main',text),'Lokasi player khusus tidak dikenal')
    pattern=r'proxy_pass\s+http://127\.0\.0\.1:'+str(old)+r'\s*;'
    need(len(re.findall(pattern,text))==1,'Upstream Node tidak unik')
    return re.sub(pattern,f'proxy_pass http://127.0.0.1:{new};\n        proxy_set_header X-Real-IP $remote_addr;',text)
def detect():
    log('1. Deteksi layanan dan data (hanya baca)')
    for program in ['pg_dump','pg_restore','psql','docker','nginx','curl','systemctl','runuser','tar','iptables','iptables-restore']:
        need(shutil.which(program),'Program belum tersedia: '+program)
    need(os.uname().machine=='x86_64','Arsitektur bukan x86_64')
    units=[x.split()[0] for x in run('systemctl','list-units','--type=service','--state=running','--no-legend','--plain').splitlines() if x.strip()]
    unit=one((u for u in units if 'backend/src/server.js' in show(u,'ExecStart')),'Unit Node tidak ditemukan atau lebih dari satu')
    user=show(unit,'User')
    need(re.fullmatch('[a-z_][a-z0-9_-]*',user) and user!='root','User layanan tidak valid')
    app=Path(show(unit,'WorkingDirectory'))
    need(app.is_absolute() and (app/'backend/src/server.js').is_file(),'WorkingDirectory Node tidak valid')
    env=Path(one(re.findall(r'(?:^|\s)(/[^\s]+)',show(unit,'EnvironmentFiles')),'EnvironmentFile tidak unik'))
    need(env.is_file() and not env.is_symlink(),'File env tidak ditemukan')
    cfg=parse(env.read_bytes().decode())
    need(cfg.get('ADMIN_HOST')==ADMIN and cfg.get('PORT','').isdigit(),'ADMIN_HOST atau PORT tidak cocok')
    need(re.fullmatch(r'[A-Za-z0-9+/]{43}=',cfg.get('VPS_SECRET_KEY','')),'VPS_SECRET_KEY lama tidak tersedia')
    storage=Path(cfg.get('STORAGE_DIR') or one([str(Path(x).parent) for x in show(unit,'ReadWritePaths').split() if x.endswith('/backups')],'Storage tidak terdeteksi'))
    need(storage.is_absolute() and storage.is_dir() and storage!=Path('/'),'Storage tidak ditemukan')
    url=urlsplit(cfg.get('DATABASE_URL',''))
    need(url.hostname in (None,'localhost','127.0.0.1') and url.port in (None,5432) and url.username in (None,user) and not url.query,'Perlu PostgreSQL lokal dengan peer auth')
    db=url.path.lstrip('/') or cfg.get('PGDATABASE')
    if not db:
        db=one(re.findall(r"""database:\s*["']([a-z0-9_]+)["']""",(app/'backend/src/db.js').read_text()),'Database Node tidak terdeteksi')
    need(re.fullmatch('[a-z][a-z0-9_]{0,62}',db) and not db.startswith('zeta_rust_test_'),'Nama DB tidak didukung')
    s=dict(unit=unit,user=user,db=db,app=str(app),env=str(env),storage=str(storage),enabled=good('systemctl','is-enabled','--quiet',unit))
    run('curl','-fsS','--max-time','5','-H','Host: '+WEB,'http://127.0.0.1:'+cfg['PORT']+'/api/health')
    need(sql(s,"select current_database() where exists(select from pg_stat_activity where datname=current_database() and usename=current_user and pid<>pg_backend_pid())")==db,'Database tidak dapat dikonfirmasi dari koneksi Node')
    s['migrations']=sql(s,'select name from migrations').splitlines()
    need('030_fintar_delivery.sql' in s['migrations'],'Skema Node sebelum 030 memerlukan migrasi terpisah')
    need(sql(s,"select count(*) from vps_orders where source<>'manual' and status not in ('deleted','cancelled','refunded')")=='0','Masih ada VPS yang dikelola worker Node')
    dump=run('nginx','-T')
    files=re.findall(r'(?m)^# configuration file (/[^\n]+):$',dump)
    sites=[]
    for name in files:
        p=Path(name)
        text=p.read_text()
        if WEB in text and ADMIN in text and 'proxy_pass' in text and 'ssl_certificate ' in text:
            sites.append(p.resolve())
    site=one(set(sites),'Vhost TLS kedua domain tidak unik atau tidak ada')
    s.update(site=str(site),nginx=files)
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0))
        s['port']=sock.getsockname()[1]
    route(site.read_text(),cfg['PORT'],s['port'])
    s['old']=cfg['PORT']
    s['volumes']=run('docker','volume','ls','-q').splitlines()
    run('docker','image','inspect','zetavnc')
    s['unitfiles']=[show(unit,'FragmentPath')]+show(unit,'DropInPaths').split()
    need(all(Path(p).is_file() for p in s['unitfiles']),'File systemd lama tidak ditemukan')
    iface=cfg.get('VNC_VPN_INTERFACE')
    wg=[line.split()[0][9:-8] for line in run('systemctl','list-units','--state=active','--no-legend','--plain','wg-quick@*.service').splitlines() if line.startswith('wg-quick@')]
    if iface: need(iface in wg,'WireGuard konfigurasi tidak aktif')
    s['wg']=[]
    for name in wg:
        path=Path('/etc/wireguard')/(name+'.conf')
        need(path.is_file(),'Konfigurasi WireGuard tidak ditemukan')
        s['wg'].append(str(path.parent))
    if not wg and Path('/etc/wireguard').exists():
        s['wg']=['/etc/wireguard']
    if not wg:
        need(not shutil.which('wg') or not run('wg','show','interfaces'),'WireGuard non-systemd tidak dikenali')
        log('WireGuard tidak aktif pada host ini')
    for k in ('FINTAR_API_KEY','FINTAR_WEBHOOK_SECRET','FINTAR_WEBHOOK_SECRET_TEST','TELEGRAM_BOT_TOKEN','TELEGRAM_CHAT_ID'):
        if not cfg.get(k) and os.getenv(k): cfg[k]=os.environ[k]
    key=cfg.get('FINTAR_API_KEY','')
    need(re.fullmatch('ft_(live|test)_[A-Za-z0-9_-]+',key) and cfg.get('FINTAR_WEBHOOK_SECRET' if key.startswith('ft_live_') else 'FINTAR_WEBHOOK_SECRET_TEST'),'Lengkapi FINTAR_API_KEY dan secret webhook sesuai mode di .env')
    return s,cfg

SYSTEM=Path('/etc/systemd/system')
CURRENT=ROOT/'current'
STATUS=STATE/'status.json'
BACKUPS=Path('/var/backups/zeta-upgrade')
def atomic(path,text,mode=0o600):
    with tempfile.NamedTemporaryFile(dir=path.parent,delete=False) as f:
        tmp=Path(f.name)
        try:
            f.write(text.encode())
            f.flush()
            if path.exists():
                st=path.stat()
                os.fchown(f.fileno(),st.st_uid,st.st_gid)
                mode=st.st_mode & 0o777
            os.fchmod(f.fileno(),mode)
            os.fsync(f.fileno())
            tmp.replace(path)
        finally:
            tmp.unlink(missing_ok=True)

def save(s,phase):
    s['phase']=phase
    atomic(STATUS,json.dumps(s))

def backup(s):
    log('2. Backup PostgreSQL, storage dan konfigurasi')
    BACKUPS.mkdir(exist_ok=True,parents=True)
    b=Path(tempfile.mkdtemp(prefix=datetime.datetime.utcnow().strftime('%Y%m%dT%H%M%SZ-'),dir=BACKUPS))
    s['backup']=str(b)
    log('Backup: '+str(b))
    with (b/'db.dump').open('wb') as f:
        result=subprocess.run(['runuser','-u',s['user'],'--','pg_dump','-Fc',s['db']],stdout=f,timeout=3600)
        need(result.returncode==0,'pg_dump gagal')
    run('pg_restore','--list',str(b/'db.dump'),timeout=300)
    paths={s['env'],s['storage'],s['site'],str(Path(s['nginx'][0]).parent),*s['unitfiles'],*s['wg']}
    paths.update(str(Path(p).resolve()) for p in s['nginx'])
    paths.update(str(p) for p in SYSTEM.glob('zeta*'))
    for p in ['/usr/local/libexec/zeta-egress','/etc/wireguard']:
        if Path(p).exists(): paths.add(p)
    top=[p for p in paths if not any(str(parent) in paths for parent in Path(p).parents)]
    run('cp','-a','--parents','--',*top,str(b),timeout=3600)
    for name in ('env','site'):
        need((b/s[name][1:]).read_bytes()==Path(s[name]).read_bytes(),'Salinan konfigurasi berbeda')
    (b/'inventory.json').write_text(json.dumps(s,indent=2))
    log('Backup dan daftar isi dump terverifikasi')

def original(s,name):
    return (Path(s['backup'])/s[name][1:]).read_bytes().decode()

FIREBASE=('VITE_FIREBASE_API_KEY','VITE_FIREBASE_AUTH_DOMAIN','VITE_FIREBASE_PROJECT_ID',
          'VITE_FIREBASE_APP_ID','FIREBASE_PROJECT_ID')

def firebase(cfg):
    values={k:cfg.get(k,'') for k in FIREBASE}
    if not any(values.values()): return {}
    need(all(re.fullmatch('[-A-Za-z0-9_.:]+',v) for v in values.values()) and
         values['FIREBASE_PROJECT_ID']==values['VITE_FIREBASE_PROJECT_ID'],
         'Konfigurasi Firebase lama belum lengkap atau ID proyek berbeda')
    return values

def configure(s,cfg):
    extra={k:v for k,v in cfg.items() if v and k in (
        'FINTAR_API_KEY','FINTAR_WEBHOOK_SECRET','FINTAR_WEBHOOK_SECRET_TEST',
        'FINTAR_FEE_BEARER','FINTAR_VA_EXPIRES_MINUTES','TELEGRAM_BOT_TOKEN',
        'TELEGRAM_CHAT_ID','ZETA_WORKERS','VPS_SECRET_KEY','CIVO_TOKEN','CIVO_REGION',
        'CIVO_NETWORK','CIVO_FIREWALL','CIVO_IMAGE','CIVO_SIZE','CIVO_PLAN',
        'CIVO_ORDER_CENTS','ADMIN_ALLOWED_IPS','SITE_FOUNDED_YEAR','EMAIL_PEPPER','PLAYER_SECRET')}
    extra.update(firebase(cfg))
    extra.setdefault('PLAYER_SECRET',secrets.token_hex(32))
    extra.setdefault('EMAIL_PEPPER',secrets.token_hex(32))
    if Path('/usr/sbin/sendmail').is_file(): extra['ZETA_SENDMAIL']='/usr/sbin/sendmail'
    extra.update(WEB_HOST=WEB,ADMIN_HOST=ADMIN,PORT=str(s['port']),GAME_NETWORK='restricted',
        PGDATABASE=s['db'],ZETA_EXISTING_DB=s['db'],ZETA_DB_ROLE=s['user'],
        FINTAR_SANDBOX='0' if cfg['FINTAR_API_KEY'].startswith('ft_live_') else '1')
    for k,v in extra.items():
        need(re.fullmatch(r'[-A-Za-z0-9_@.,:/+=]+',v),'Format env tidak didukung: '+k)
    atomic(CONF/'site.env',''.join(k+'='+v+'\n' for k,v in extra.items()))
    atomic(CONF/'probe.env','ZETA_PROBE=1\n')
    old=original(s,'env')
    old_cfg=parse(old)
    appended={k:v for k,v in extra.items()
              if k.startswith(('FINTAR_','TELEGRAM_')) and not old_cfg.get(k)}
    updated=remove_env(old,{'GATEWAY_API_KEY','CALLBACK_SECRET',*appended})
    if appended:
        newline='\r\n' if '\r\n' in old else '\n'
        if updated and not updated.endswith('\n'): updated+=newline
        updated+=''.join(k+'='+v+newline for k,v in appended.items())
    return updated


def repair_bridge():
    if not good('docker','network','inspect','zeta-game'): return
    net,=json.loads(run('docker','network','inspect','zeta-game'))
    options=net.get('Options') or {}
    ipam=net['IPAM'].get('Config') or []
    bridge=options.get('com.docker.network.bridge.name')
    if (net['Driver']=='bridge' and not net['EnableIPv6'] and not net['Internal']
            and len(ipam)==1 and ipam[0].get('Subnet')=='172.30.240.0/24'
            and options.get('com.docker.network.bridge.enable_icc')=='false' and bridge=='zeta-game'):
        return
    need(net['Driver']=='bridge' and bridge=='zeta-game' and not net.get('Containers')
         and not net.get('Labels'),'Bridge konflik atau masih dipakai, tidak aman untuk diganti')
    # Docker refuses removal if an endpoint joined since inspect. Never disconnect a client.
    run('docker','network','rm',net['Id'])

def download(archive):
    run('curl','-fsSL','--retry','3','-H','Accept: application/octet-stream',
        'https://api.github.com/repos/sannforvnc/vnc/releases/assets/'+ASSET,'-o',str(archive),timeout=600)
    need(hashlib.sha256(archive.read_bytes()).hexdigest()==SHA,'Checksum rilis tidak cocok')

def restore_google(s):
    # Existing Rust installation: replace the executable and the two assets only.
    # No migrations, Nginx reload, Docker stop or legacy service restart.
    envfile=CONF/'site.env'
    saved=envfile.read_text()
    current=parse(saved)
    values=firebase(current) or firebase(parse(Path(s['env']).read_text()))
    need(values,'Konfigurasi Firebase tidak tersedia di .env lama')
    if current.get('ZETA_GOOGLE_RELEASE')==SHA:
        smoke(s,True)
        log('Login Google sudah terpasang.')
        return
    need(current.get('PGDATABASE')==s['db'] and current.get('WEB_HOST')==WEB,'Konfigurasi Rust berbeda')
    smoke(s,True)
    with tempfile.TemporaryDirectory(dir=ROOT) as tmp:
        archive=Path(tmp)/'release'
        download(archive)
        files=['zetavnc-port','server/assets/google.js','server/assets/site.css']
        run('tar','--no-same-owner','-xzpf',str(archive),'-C',tmp,*['./'+name for name in files])
        b=Path(tempfile.mkdtemp(prefix='google-',dir=BACKUPS))
        log('Backup portal: '+str(b))
        shutil.copy2(envfile,b/'site.env')
        for name in files:
            target=CURRENT/name
            if target.exists(): shutil.copy2(target,b/target.name)
        try:
            for name in files:
                (Path(tmp)/name).replace(CURRENT/name)
            updated=remove_env(saved,{*FIREBASE,'ZETA_GOOGLE_RELEASE'}).rstrip('\n')+'\n'
            atomic(envfile,updated+''.join(k+'='+v+'\n' for k,v in values.items())+'ZETA_GOOGLE_RELEASE='+SHA+'\n')
            run('systemctl','restart',UNIT)
            smoke(s,True)
            for path in ('masuk','daftar'):
                body=run('curl','-fsS','--max-time','6','--resolve',WEB+':443:127.0.0.1','https://'+WEB+'/'+path)
                need('/assets/google.js' in body,'Tombol Google tidak muncul')
            run('curl','-fsS','--max-time','6','--resolve',WEB+':443:127.0.0.1','https://'+WEB+'/assets/google.js')
        except BaseException:
            for name in files:
                target=CURRENT/name
                if (b/target.name).exists():
                    shutil.copy2(b/target.name,Path(tmp)/target.name)
                    (Path(tmp)/target.name).replace(target)
                else: target.unlink(missing_ok=True)
            atomic(envfile,saved)
            run('systemctl','restart',UNIT)
            smoke(s,True)
            raise
    log('Login Google aktif di /masuk dan /daftar.')

def prepare(s,cfg):
    log('3. Verifikasi rilis Rust dan kapasitas VPS')
    with tempfile.TemporaryDirectory() as tmp:
        archive=Path(tmp)/'release'
        download(archive)
        ROOT.mkdir(exist_ok=True)
        ROOT.chmod(0o755)
        with tempfile.TemporaryDirectory(dir=ROOT) as work:
            run('tar','--no-same-owner','-xzpf',str(archive),'-C',work)
            owner=Path(work)
            owner.chmod(0o755)
            if CURRENT.exists(): CURRENT.rename(ROOT/('prior-'+secrets.token_hex(8)))
            owner.rename(CURRENT)
    CONF.mkdir(exist_ok=True)
    run('install','-d','-m700','-o',s['user'],str(ROOT/'backups'))
    mem={k:int(v.split()[0]) for k,v in (line.split(':') for line in Path('/proc/meminfo').read_text().splitlines())}
    if mem['MemAvailable']<1024*1024 and not mem['SwapTotal']:
        swap=STATE/'swap'
        if not swap.exists():
            need(shutil.disk_usage(STATE).free>2*1024**3,'Ruang untuk swap tidak cukup')
            with tempfile.NamedTemporaryFile(dir=STATE) as f:
                run('fallocate','-l','512M',f.name)
                run('mkswap',f.name)
                os.link(f.name,swap)
        run('swapon',str(swap))
    updated=configure(s,cfg)
    log('4. Periksa bridge dan egress game')
    repair_bridge()
    policy=CURRENT/'deployment/scripts/game-egress.sh'
    installed=Path('/usr/local/libexec/zeta-egress')
    if not installed.is_file() or installed.read_bytes()!=policy.read_bytes() or not good('/usr/local/libexec/zeta-egress','--check') or not good('systemctl','is-active','--quiet','zeta-egress.socket'):
        run('bash','deployment/scripts/setup-egress.sh',cwd=CURRENT)
    need(run('/usr/local/libexec/zeta-egress','--check')=='OK','Egress tidak valid')
    log('5. Migrasi tambahan 031, 033, 034 dalam satu transaksi')
    migrations=CURRENT/'additive'
    migrations.mkdir()
    migrations.chmod(0o755)
    for name in ['031_portal.sql','033_plan_requests.sql','034_operations.sql']:
        shutil.copy(CURRENT/'database/migrations'/name,migrations)
    run('runuser','-u',s['user'],'--','env','PGDATABASE='+s['db'],'./zetavnc-port','migrate','additive',cwd=CURRENT,timeout=45)
    for item in ['zeta-ops.service','zeta-ops.timer']:
        atomic(SYSTEM/item,(CURRENT/'scripts'/item).read_text(),0o644)
    atomic(SYSTEM/UNIT,f"""[Unit]
Description=ZetaVNC Rust
After=postgresql.service docker.service
Requires=postgresql.service docker.service
[Service]
User={s['user']}
SupplementaryGroups=docker
WorkingDirectory={CURRENT}
EnvironmentFile={CONF}/site.env
EnvironmentFile=-{CONF}/probe.env
ExecStart={CURRENT}/zetavnc-port upgrade
MemoryHigh=192M
MemoryMax=288M
Restart=on-failure
RestartSec=5
UMask=0077
PrivateTmp=true
NoNewPrivileges=true
[Install]
WantedBy=multi-user.target
""",0o644)
    run('systemctl','daemon-reload')
    return updated

def smoke(s,public=False):
    import time
    for path in ['/api/health','/masuk','/']:
        for _ in range(15):
            try:
                args=['--resolve',WEB+':443:127.0.0.1','https://'+WEB+path] if public else ['-H','Host: '+WEB,'http://127.0.0.1:'+str(s['port'])+path]
                body=run('curl','-fsS','--max-time','4',*args)
                if body and (path!='/api/health' or '"porting"' in body): break
            except RuntimeError: pass
            time.sleep(.4)
        else: raise RuntimeError('Smoke test gagal: '+path)

def proxy(s,text):
    atomic(Path(s['site']),text)
    run('nginx','-t')
    run('systemctl','reload','nginx')

def idle(s):
    need(sql(s,'select count(*) from emulator_instances where ended is null')=='0',
         'Ada sesi VNC aktif. Ulangi setelah sesi pelanggan selesai.')

def local_sessions(s):
    rows=sql(s,"select id::text,region_id is null from emulator_instances where ended is null").splitlines()
    need(all(row.endswith('|t') for row in rows),'Ada sesi worker region. Hentikan dari panel worker dahulu.')
    ids=[row[:-2] for row in rows]
    need(all(re.fullmatch('[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}',i) for i in ids),'ID sesi tidak valid')
    return ids

def stop_sessions(s):
    # The legacy server has stopped accepting starts. Preserve the named /save volumes.
    ids=local_sessions(s)
    log(f'Menghentikan {len(ids)} sesi lokal; volume simpanan dipertahankan.')
    targets=[]
    for ident in ids:
        name='zeta-'+ident
        cid=run('docker','ps','-aq','--no-trunc','--filter','name=^/'+name+'$')
        if not cid: continue
        info=json.loads(run('docker','inspect','--type=container',cid))[0]
        need(info['Name']=='/'+name and info['Config']['Image'] in ('zetavnc','zetavnc:latest')
             and any(m.get('Name')==name and m['Destination']=='/save' for m in info['Mounts']),
             'Container tidak cocok dengan sesi ZetaVNC')
        targets.append(cid)
    for cid in targets:
        # AutoRemove containers may disappear as soon as they stop.
        if good('docker','stop','-t','10',cid):
            good('docker','rm',cid)
        need(not run('docker','ps','-aq','--filter','id='+cid),'Container sesi belum berhenti')
    if ids:
        sql(s,"with closed as (update emulator_instances set ended=now(),state='Stopped' "
              "where ended is null and region_id is null and id in ("+
              ','.join("'"+i+"'" for i in ids)+") returning id) "
              "delete from session_vnc_ips where instance in (select id from closed)")
    idle(s)

def check_sessions(s,restart):
    if restart: local_sessions(s)
    else: idle(s)

def stop_idle(s,unit):
    # Block new slot inserts between the last check and the service stop.
    with subprocess.Popen(['runuser','-u',s['user'],'--','psql','-XAtq','-v','ON_ERROR_STOP=1','-d',s['db']],
                          stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True) as p:
        try:
            p.stdin.write("begin; set local lock_timeout='5s'; lock table emulator_instances in share mode; select count(*) from emulator_instances where ended is null;\n")
            p.stdin.flush()
            need(p.stdout.readline().strip()=='0','Sesi aktif atau tabel sesi sibuk')
            run('systemctl','stop',unit)
        finally:
            p.stdin.close()


def rollback(s):
    log('Rollback ke Node: '+s['unit'])
    phase=s['phase']
    if phase=='node':
        log('Rollback sudah selesai')
        return
    if phase in ('public','active') and good('systemctl','is-active','--quiet',UNIT):
        stop_idle(s,UNIT)
    if phase in ('switch','public','active'):
        if phase=='switch': run('systemctl','stop',UNIT)
        atomic(Path(s['env']),original(s,'env'))
        if s['enabled']: run('systemctl','enable',s['unit'])
        run('systemctl','start',s['unit'])
        run('curl','-fsS','--max-time','5','--retry','6','--retry-connrefused','-H','Host: '+WEB,'http://127.0.0.1:'+s['old']+'/api/health')
    if phase!='prepare':
        if phase!='probe' or Path(s['site']).read_text()==canary(s):
            proxy(s,original(s,'site'))
        run('systemctl','disable','--now',UNIT,'zeta-ops.timer')
        good('systemctl','stop','zeta-ops.service')
    save(s,'node')
    log('Node aktif. Database tetap memakai data terbaru.')

def canary(s):
    before=original(s,'site')
    old='http://127.0.0.1:'+s['old']
    rules='''map "$remote_addr:$uri" $zeta_upgrade_port {
    default %s;
    ~^127[.]0[.]0[.]1:/(api/health|masuk)?$ %d;
    ~:/api/fintar/webhook$ %d;
}
'''%(s['old'],s['port'],s['port'])
    return rules+re.sub(re.escape(old)+r'\s*;', 'http://127.0.0.1:$zeta_upgrade_port;',before)

def upgrade(s,cfg,restart=False):
    updated=prepare(s,cfg)
    log('6. Smoke test pada port terpisah')
    save(s,'probe')
    run('systemctl','start',UNIT)
    smoke(s)
    for key in ('site','env'):
        need(Path(s[key]).read_bytes()==original(s,key).encode(),'Konfigurasi berubah selama upgrade')
    log('7. Alihkan webhook dan probe lokal, jalankan selftest kritis')
    proxy(s,canary(s))
    smoke(s,True)
    test=subprocess.run(['bash','scripts/vps-selftest.sh'],cwd=CURRENT,timeout=1800)
    need(test.returncode==0,'Selftest kritis gagal, lihat FAIL di log')
    need(Path(s['site']).read_text()==canary(s) and Path(s['env']).read_bytes()==original(s,'env').encode(),'Konfigurasi berubah saat selftest')
    check_sessions(s,restart)
    log('8. Pindahkan layanan pelanggan')
    save(s,'switch')
    if restart:
        run('systemctl','stop',s['unit'])
        stop_sessions(s)
    else:
        stop_idle(s,s['unit'])
    (CONF/'probe.env').unlink()
    run('systemctl','restart',UNIT)
    smoke(s)
    atomic(Path(s['env']),updated)
    run('systemctl','enable',UNIT)
    if s['enabled']: run('systemctl','disable',s['unit'])
    run('systemctl','enable','--now','zeta-ops.timer')
    run('systemctl','is-active','--quiet','zeta-ops.timer')
    save(s,'public')
    proxy(s,route(original(s,'site'),s['old'],s['port']))
    smoke(s,True)
    save(s,'active')
    log('Rust aktif. Unit Node dan backup dipertahankan: '+s['backup'])

def main():
    os.chdir('/')
    for key in list(os.environ):
        if key.startswith(('PG','DOCKER_')) or key in ('BASH_ENV','ENV','PYTHONPATH','PYTHONHOME'):
            del os.environ[key]
    need(sys.argv[1:] in ([],['--rollback'],['--restart-sessions']),'Pilihan: --rollback atau --restart-sessions')
    restart=sys.argv[1:]==['--restart-sessions']
    reverting=sys.argv[1:]==['--rollback']
    lock=os.open('/var/backups' if Path('/var/backups').is_dir() else '/var',os.O_RDONLY)
    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    if STATUS.is_file():
        prev=json.loads(STATUS.read_text())
        if reverting or prev['phase'] not in ('node','active'):
            rollback(prev)
            if not reverting: log('Upgrade sebelumnya terputus. Ulangi setelah memeriksa log.'); return 1
            return 0
        if prev['phase']=='active':
            restore_google(prev)
            return 0
    else:
        need(not reverting,'Tidak ada upgrade untuk di-rollback')
        for p in [ROOT,CONF,STATE,SYSTEM/UNIT,SYSTEM/'zeta-ops.service',SYSTEM/'zeta-ops.timer']:
            need(not p.exists() and not p.is_symlink(),'Lokasi sudah digunakan: '+str(p))
    s,cfg=detect()
    check_sessions(s,restart)
    for key in ('app','storage'):
        need(not BACKUPS.resolve().is_relative_to(Path(s[key]).resolve()),'Backup harus di luar aplikasi')
    backup(s)
    STATE.mkdir(exist_ok=True)
    save(s,'prepare')
    try:
        upgrade(s,cfg,restart)
    except BaseException:
        for sig in (signal.SIGINT,signal.SIGTERM,signal.SIGHUP): signal.signal(sig,signal.SIG_IGN)
        rollback(s)
        raise
    return 0

if __name__=='__main__':
    def interrupted(*_):
        raise RuntimeError('Upgrade terinterupsi')
    for sig in (signal.SIGINT,signal.SIGTERM,signal.SIGHUP): signal.signal(sig,interrupted)
    try:
        sys.exit(main())
    except Exception as error:
        log('GAGAL: '+(str(error) if isinstance(error,RuntimeError) else type(error).__name__))
        sys.exit(1)
PY
