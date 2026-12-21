"""Run only on the standalone Rust sandbox host. Output deliberately excludes provider payloads."""
import json, os, re, secrets, subprocess, time, uuid
from urllib.request import Request, build_opener, HTTPRedirectHandler
from urllib.error import HTTPError
from urllib.parse import urlsplit

from ops import ROLE,backup,sql
from probe import portal
import hashlib,hmac
results=[]
warnings=[]
def check(label, fn, fix='Periksa Docker, image dan batas cgroup', critical=True):
    try:
        info=fn()
        print("PASS",label,info or "",flush=True)
        results.append(True)
    except Exception as err:
        if isinstance(err,HTTPError) and err.code==403 and b"verification_required" in err.read(8192):
            sql("update portal_ops set verification=true")
            fix="Akun Fintar belum terverifikasi"
        print("FAIL" if critical else "WARN",label,type(err).__name__,fix,flush=True)
        if critical: results.append(False)
        else: warnings.append(label)

def run(*cmd,timeout=30,**kw):
    return subprocess.check_output(cmd,text=True,stderr=subprocess.DEVNULL,timeout=timeout,**kw).strip()

def require(test):
    if not test:
        raise ValueError()

def docker(*args):
    return run("docker",*args)

def ready(cid):
    docker("exec",cid,"bash","-ec","grep -qx java /proc/[0-9]*/comm; read -rt 2 banner </dev/tcp/127.0.0.1/5900; [[ $banner == RFB* ]]")

def bench(image):
    start=time.monotonic()
    cid=docker("create","-i","--pull=never","--network=none","--read-only","--cap-drop=ALL",
               "--user=12001:12001","--security-opt=no-new-privileges","--memory=512m","--cpus=1","--pids-limit=128",
               "--tmpfs","/tmp:size=64m,mode=1777","--tmpfs","/save:size=16m,uid=12001,gid=12001",image,"240","320")
    try:
        with open("fixtures/probe.jar","rb") as game:
            payload=secrets.token_hex(4).encode()+b"\n"+game.read()
        proc=subprocess.Popen(["docker","start","-ai",cid],stdin=subprocess.PIPE,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        proc.stdin.write(payload)
        proc.stdin.close()
        for _ in range(60):
            require(proc.poll() is None)
            time.sleep(1)
            try:
                ready(cid)
                break
            except subprocess.CalledProcessError:
                continue
        else:
            raise TimeoutError()
        elapsed=time.monotonic()-start
        docker("exec",cid,"bash","-ec",'[[ $(cat /sys/fs/cgroup/memory.max) == 536870912 && $(cat /sys/fs/cgroup/pids.max) == 128 ]]; read quota period </sys/fs/cgroup/cpu.max; [[ $quota == "$period" ]]')
        stats=docker("stats","--no-stream","--format","{{.MemUsage}} CPU={{.CPUPerc}}",cid)
        for _ in range(12):
            time.sleep(5)
            ready(cid)
        return f"start={elapsed:.2f}s RAM={stats} AFK=60s"
    finally:
        docker("rm","-f",cid)

def network(probe):
    require(run("/usr/local/libexec/zeta-egress","--check")=="OK")
    return docker("run","--rm","--pull=never","--network=zeta-game","--dns=1.1.1.1","--cap-drop=ALL","--read-only","--user=12001",
                  "--entrypoint=bash","zetavnc","-ec",probe)

class Direct(HTTPRedirectHandler):
    def redirect_request(self,*args): return None

def post(url,data,key=None,uid=None):
    headers={"Content-Type":"application/json"}
    if key:
        headers.update({"Authorization":"Bearer "+key,"Idempotency-Key":uid})
    with build_opener(Direct).open(Request(url,json.dumps(data).encode(),headers),timeout=15) as r:
        return r.read(131072)

def public():
    host=os.environ["WEB_HOST"]
    require(re.fullmatch(r"[a-zA-Z0-9.-]+",host))
    try:
        post("https://"+host+"/api/fintar/webhook",{})
    except HTTPError as e:
        require(e.code==401)
        return
    raise ValueError()

def payment(method):
    key=os.environ["FINTAR_API_KEY"]
    live=key.startswith("ft_live_")
    require(live or key.startswith("ft_test_"))
    uid=str(uuid.uuid4())
    data=json.loads(post("https://api.fintar.id/v1/transactions",dict(external_id=uid,payment_methods=[method],
        customer=dict(name="Zeta Test",email="test@example.com"),description="Uji Zeta",
        order_items=[dict(name="Tes",price=20000,quantity=1)],expires_in_minutes=60,fee_bearer="customer"),key,uid))
    data=data.get("data",data)
    require(data["livemode"] is live and data["external_id"]==uid)
    require(data["payment_method"]==method and data["payment"].get("qr_string" if method=="qris" else "payment_code"))
    if live: return
    token=urlsplit(data["checkout_url"]).path.split("/p/")[-1]
    require(re.fullmatch(r"[a-zA-Z0-9_-]+",token))
    ref=data["id"]
    require(re.fullmatch(r"payreq_[a-zA-Z0-9_-]+",ref))
    def sql(statement):
        return run("runuser","-u",ROLE,"--","psql","-XAtq","-v","ON_ERROR_STOP=1","-d",os.environ["PGDATABASE"],"-c",statement)
    # No customer or wallet is linked to this diagnostic invoice.
    sql(f"""insert into invoices(id,provider,kind,method,gateway,livemode,fee_bearer,status,plan)
        values('{uid}','{ref}','topup','{"qris_v2" if method=="qris" else method}','fintar',false,'customer','PENDING','{{"price":20000}}')""")
    try:
        post("https://api.fintar.id/api/v1/checkout/"+token+"/simulate-payment",{"outcome":"succeeded"})
        for _ in range(45):
            time.sleep(2)
            if sql(f"select count(*) from payment_webhooks where invoice='{uid}' and event_type='payment.paid' and not livemode")!="0":
                return
        raise TimeoutError()
    finally:
        sql(f"update invoices set status='FAILED',provider=null,webhook_due=null where id='{uid}' and uid is null")

def signed():
    live=os.environ["FINTAR_API_KEY"].startswith("ft_live_")
    secret=os.environ["FINTAR_WEBHOOK_SECRET" if live else "FINTAR_WEBHOOK_SECRET_TEST"]
    require(bool(secret))
    event="evt_"+secrets.token_hex(16)
    body=json.dumps(dict(id=event,type="probe.ping",livemode=live,data={})).encode()
    stamp=str(int(time.time()))
    signature=hmac.new(secret.encode(),stamp.encode()+b"."+body,hashlib.sha256).hexdigest()
    headers={"Content-Type":"application/json","Fintar-Event-Id":event,"Fintar-Signature-V1":f"t={stamp},v1={signature}"}
    with build_opener(Direct).open(Request("https://"+os.environ["WEB_HOST"]+"/api/fintar/webhook",body,headers),timeout=15) as r:
        require(r.status==200)
    require(sql(f"select count(*) from payment_webhooks where event='{event}'")=="1")

check("login + emulator start/stop + slot",portal,"Periksa PostgreSQL, Docker dan image zetavnc")
check("backup + restore",lambda:backup(True),"Periksa ruang disk dan hak akses database")
check("NTP",lambda:require(run("timedatectl","show","-p","NTPSynchronized","--value")=="yes"),"Aktifkan NTP")
if not os.getenv("ZETA_EXISTING_DB"): check("FreeJ2ME Plus build",lambda:require(bool(run("bash","scripts/build-plus.sh",timeout=600))),critical=False)
for image in (["zetavnc"] if not os.getenv("ZETA_EXISTING_DB") else []):
    check(image+" cgroup + Java + RFB + soak",lambda:bench(image),critical=image=="zetavnc")
def compile_probe(work):
    cid=docker("create","--network=none","--pull=never","zetavnc")
    try:
        docker("cp",cid+":/opt/freej2me.jar",work+"/api.jar")
    finally:
        docker("rm",cid)
    run("javac","--release","17","-cp",work+"/api.jar","-d",work,"scripts/GameProbe.java")
def connector():
    import tempfile
    require(run("/usr/local/libexec/zeta-egress","--check")=="OK")
    with tempfile.TemporaryDirectory() as work:
        if os.path.isfile("scripts/GameProbe.class"):
            import shutil
            shutil.copyfile("scripts/GameProbe.class",work+"/GameProbe.class")
        else:
            compile_probe(work)
        os.chmod(work,0o755)
        os.chmod(work+"/GameProbe.class",0o644)
        output=docker("run","--rm","--pull=never","--network=zeta-game","--dns=1.1.1.1",
                      "--read-only","--cap-drop=ALL","--security-opt=no-new-privileges",
                      "--memory=512m","--cpus=1","--pids-limit=128","--user=12001:12001",
                      "-v",work+":/probe:ro","--entrypoint=java","zetavnc",
                      "-cp","/probe:/opt/freej2me.jar","GameProbe")
        require(output.endswith("OK"))
check("FreeJ2ME Connector HTTP + socket",connector)
def worker(region):
    require(str(uuid.UUID(region))==region)
    require(run("runuser","-u",ROLE,"-G","docker","--","docker","--context","zeta-"+region,"run","--rm","--network=none","--pull=never","--entrypoint=id","zetavnc","-u")=="12001")
if not os.getenv("ZETA_WORKERS"):
    warnings.append("Worker region belum dikonfigurasi")
for region in filter(None,os.getenv("ZETA_WORKERS","").split(",")):
    check("Worker "+region,lambda:worker(region),critical=False)
check("bridge DNS",lambda:network("getent hosts example.com >/dev/null"))
check("egress TCP socket",lambda:network("timeout 6 bash -c 'exec 3<>/dev/tcp/example.com/443'"))
check("HTTP",lambda:network("exec 3<>/dev/tcp/example.com/80; printf 'HEAD / HTTP/1.0\\r\\nHost: example.com\\r\\n\\r\\n' >&3; read -rt 8 line <&3; [[ $line == HTTP/* ]]"))
check("SIGKILL + restart + slot",lambda:run("bash","scripts/vps_slots.sh",timeout=90) and None)
check("Nginx public webhook",public,"Periksa TLS, DNS dan WAF")
check("Webhook bertanda tangan",signed,"Periksa secret webhook, DNS dan WAF")
for method in ("qris","va_bri"):
    check("Fintar "+method,lambda:payment(method),"Periksa API key, metode aktif dan webhook")
if all(results):
    sql("update portal_ops set verification=false")
sql("update portal_ops set warnings='"+", ".join(warnings).replace("'","''")+"'")
print("PASS",sum(results),"FAIL",results.count(False))
raise SystemExit(int(not all(results)))
