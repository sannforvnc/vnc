"""Exercise standalone bootstrap with synthetic Node files and mocked host operations."""
from pathlib import Path
from unittest.mock import patch
import tempfile, subprocess, types, json

source=Path('scripts/upgrade-in-place.sh').read_text().split("<<'PY'\n",1)[1].rsplit('\nPY',1)[0]
u=types.ModuleType('upgrade')
exec(compile(source,'upgrade-in-place.sh','exec'),vars(u))
nginx=Path('deployment/nginx/zetavnc.conf').read_text().replace('__WEB__',u.WEB).replace('__ADMIN__',u.ADMIN)
nginx=nginx.replace('listen 80;', 'listen 443 ssl; ssl_certificate /example;')
env='ADMIN_HOST='+u.ADMIN+'\nPORT=3000\nVPS_SECRET_KEY='+'A'*43+'=\nGATEWAY_API_KEY=old\nCALLBACK_SECRET=old\nFINTAR_API_KEY=ft_test_example\nFINTAR_WEBHOOK_SECRET_TEST=example\n'

# A valid systemd environment can contain repeated keys, semicolon comments,
# ignored headings, and quoted or continued values.
legacy_note="LEGACY_NOTE='first line\nCALLBACK_SECRET=part of note\nPORT=also note'\n"
env=("; konfigurasi lama\nKonfigurasi VPS\nPORT=3999\n"
     "FINTAR_API_KEY=ft_test_obsolete\n"+env+legacy_note
     +"GATEWAY_API_KEY='obsolete\nsecond line'\nTELEGRAM_CHAT_ID=\n")
assert u.parse(env)['PORT']=='3000'
assert u.parse(env)['FINTAR_API_KEY']=='ft_test_example'
assert u.parse(env)['LEGACY_NOTE']=='first line\nCALLBACK_SECRET=part of note\nPORT=also note'
assert u.parse('PORT=3000\r\nSECRET="test\r\nvalue"\r\n')=={'PORT':'3000','SECRET':'test\nvalue'}
assert u.parse("NAME=one\\\ntwo\nPASS=abc#def\nQ='a''b'\n") == {
    'NAME':'onetwo','PASS':'abc#def','Q':'ab'}
try:
    u.parse("PORT=3000\nSECRET='private-fixture")
except RuntimeError as err:
    assert 'SECRET (baris 2)' in str(err) and 'private-fixture' not in str(err)
else:
    raise AssertionError('unterminated quote accepted')

def scenario(root,fail,restart=False):
    u.CONF=root
    u.STATUS=root/'status.json'
    u.BACKUPS=root/'backups'
    site=root/'nginx'/'site'
    site.parent.mkdir()
    site.write_text(nginx)
    app=root/'app'
    (app/'backend/src').mkdir(parents=True)
    (app/'backend/src/server.js').touch()
    (app/'backend/src/db.js').write_text(Path('backend/src/db.js').read_text())
    (app/'storage').mkdir()
    (app/'storage/save').write_text('save')
    (app/'.env').write_text(env)
    unit=root/'custom.service'
    unit.touch()
    attrs=dict(User='custom',WorkingDirectory=str(app),EnvironmentFiles=str(app/'.env')+' (ignore_errors=no)',
               ReadWritePaths=str(app/'storage/backups'),ExecStart='node backend/src/server.js',
               FragmentPath=str(unit),DropInPaths='')
    calls=[]
    ident='12345678-1234-1234-1234-123456789012'
    name='zeta-'+ident
    active=restart
    real=u.run
    def run(*args,**kw):
        calls.append(args)
        if args[:3]==('docker','ps','-aq') and args[-1].startswith('name='): return 'cid'
        if args[:2]==('docker','inspect'):
            return json.dumps([dict(Name='/'+name,Config=dict(Image='zetavnc'),
                                    Mounts=[dict(Name=name,Destination='/save')])])
        if args[0]=='cp': return real(*args,**kw)
        if args[:2]==('systemctl','list-units'): return 'custom.service loaded active running Custom'
        if args[:2]==('nginx','-T'): return '# configuration file '+str(site)+':'
        if args[0]=='wg': return ''
        return ''
    u.run=run
    u.sql=lambda s,q:'zetavnc' if 'current_database' in q else '030_fintar_delivery.sql' if 'migrations' in q else '0'
    oldsql=u.sql
    def session_sql(s,q):
        nonlocal active
        if 'select id::text,region_id' in q: return ident+'|t' if active else ''
        if 'with closed' in q:
            assert ident in q and ('docker','rm','cid') in calls
            active=False
        if 'from emulator_instances' in q: return str(int(active))
        return oldsql(s,q)
    u.sql=session_sql
    if restart:
        try: u.check_sessions({},False)
        except RuntimeError: pass
        else: raise AssertionError('default accepted active session')
    u.show=lambda unit,k:attrs[k]
    with patch.object(u.shutil,'which',return_value=True):
        s,cfg=u.detect()
    cfg['TELEGRAM_CHAT_ID']='101'
    assert s['unit']==unit.name and s['db']=='zetavnc'
    with patch.object(subprocess,'run',return_value=types.SimpleNamespace(returncode=1)):
        try: u.backup(s)
        except RuntimeError: pass
        else: raise AssertionError('accepted failed dump')
    assert site.read_text()==nginx and not u.STATUS.exists()
    # Copy fixture paths only; no host /etc in this test.
    s['wg']=[]
    u.SYSTEM=root/'unused'
    def fake_dump(*a,**kw):
        kw['stdout'].write(b'dump')
        return types.SimpleNamespace(returncode=0)
    real_run=subprocess.run
    def dispatch(args,*a,**kw):
        if args[:3]==('docker','ps','-aq') and args[-1].startswith('name='): return 'cid'
        if args[:2]==('docker','inspect'):
            return json.dumps([dict(Name='/'+name,Config=dict(Image='zetavnc'),
                                    Mounts=[dict(Name=name,Destination='/save')])])
        if args[0]=='cp': return real_run(args,*a,**kw)
        return fake_dump(args,*a,**kw)
    with patch.object(subprocess,'run',dispatch): u.backup(s)
    assert (Path(s['backup'])/s['storage'][1:]/'save').read_text()=='save'
    u.prepare=u.configure
    u.stop_idle=lambda s,unit:calls.append(('stop',unit))
    def smoke(s,public=False):
        if public and s['phase']=='probe':
            assert '$zeta_upgrade_port' in site.read_text() and 'api/fintar/webhook' in site.read_text()
        if fail=='public' and s['phase']=='public': raise RuntimeError('smoke failed')
    u.smoke=smoke
    u.save(s,'prepare')
    with patch.object(subprocess,'run',return_value=types.SimpleNamespace(returncode=int(fail=='gate'))):
        try: u.upgrade(s,cfg,restart)
        except RuntimeError:
            assert fail
        else:
            assert not fail and json.loads(u.STATUS.read_text())['phase']=='active'
            expected=env.replace('GATEWAY_API_KEY=old\n','').replace('CALLBACK_SECRET=old\n','')
            expected=expected.replace("GATEWAY_API_KEY='obsolete\nsecond line'\n",'')
            expected=expected.replace('TELEGRAM_CHAT_ID=\n','')+'TELEGRAM_CHAT_ID=101\nFINTAR_SANDBOX=1\n'
            assert (app/'.env').read_text()==expected
            assert u.parse((app/'.env').read_text())['VPS_SECRET_KEY']==cfg['VPS_SECRET_KEY']
            assert str(s['port']) in site.read_text()
    u.rollback(s)
    u.rollback(s)
    assert (app/'.env').read_text()==env and site.read_text()==nginx
    if restart:
        assert active==(fail=='gate')
        assert not any(c[:3]==('docker','volume','rm') for c in calls)
        if fail=='gate':
            assert ('systemctl','stop',unit.name) not in calls
        else:
            assert calls.index(('systemctl','stop',unit.name))<calls.index(('docker','stop','-t','10','cid'))
    else:
        assert (('stop',unit.name) in calls)==(fail!='gate')
    assert not any('dropdb' in call for call in calls)

for fail in ('gate','public',None):
    with tempfile.TemporaryDirectory() as d: scenario(Path(d),fail)
    with tempfile.TemporaryDirectory() as d: scenario(Path(d),fail,True)
print('PASS detection, backup failure, staged switch, failed selftest, failed public smoke, manual rollback twice')

net=dict(Id='managed',Driver='bridge',EnableIPv6=False,Internal=False,IPAM=dict(Config=[]),
         Options={'com.docker.network.bridge.name':'zeta-game'},Containers={'active':{}})
commands=[]
def docker(*args):
    commands.append(args)
    return json.dumps([net])
u.run=docker
try: u.repair_bridge()
except RuntimeError: pass
else: raise AssertionError('active network replaced')
assert not any('rm' in c for c in commands)
net['Containers']={}
u.repair_bridge()
assert commands[-1]==('docker','network','rm','managed')
net['IPAM']['Config']=[{'Subnet':'172.30.240.0/24'}]
net['Options']['com.docker.network.bridge.enable_icc']='false'
u.repair_bridge()
assert sum('rm' in c for c in commands)==1
print('PASS bridge reuse and protection for active endpoints')

def google_update(root):
    u.ROOT=root
    u.CURRENT=root/'current'
    u.CONF=root
    u.BACKUPS=root/'backups'
    u.BACKUPS.mkdir()
    (u.CURRENT/'server/assets').mkdir(parents=True)
    binary=u.CURRENT/'zetavnc-port'
    binary.write_text('old')
    (u.CURRENT/'server/assets/site.css').write_text('old')
    old='PGDATABASE=existing\nWEB_HOST='+u.WEB+'\nPLAYER_SECRET=keep\n'
    site=root/'site.env'
    site.write_text(old)
    legacy=root/'legacy'
    legacy.write_text('VITE_FIREBASE_API_KEY=sample\nVITE_FIREBASE_AUTH_DOMAIN=sample.firebaseapp.com\nVITE_FIREBASE_APP_ID=1:1:web:test\nVITE_FIREBASE_PROJECT_ID=sample\nFIREBASE_PROJECT_ID=sample\n')
    state=dict(env=str(legacy),db='existing')
    calls=[]
    fail=True
    def run(*args,**kwargs):
        calls.append(args)
        if args[0]=='tar':
            for f in args[6:]:
                target=Path(args[5])/f
                target.parent.mkdir(exist_ok=True,parents=True)
                target.write_text('new')
        if args[0]=='curl':
            return '' if fail else '/assets/google.js'
    u.run=run
    u.download=lambda path:None
    u.smoke=lambda *a:None
    try: u.restore_google(state)
    except RuntimeError: pass
    else: raise AssertionError('Missing button did not roll back')
    assert binary.read_text()=='old' and site.read_text()==old
    assert not (u.CURRENT/'server/assets/google.js').exists()
    fail=False
    u.restore_google(state)
    assert binary.read_text()=='new' and site.read_text().startswith(old)
    assert u.parse(site.read_text())['FIREBASE_PROJECT_ID']=='sample'
    calls.clear()
    u.restore_google(state)
    assert not calls

with tempfile.TemporaryDirectory() as d: google_update(Path(d))
print('PASS existing Rust Google login upgrade, rollback and repeat')
