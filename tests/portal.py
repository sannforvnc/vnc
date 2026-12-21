"""Rust staging end-to-end checks, disposable PostgreSQL and loopback provider only."""
import concurrent.futures as futures
import datetime as dt
import hashlib
import hmac
import http.client
import http.server
import json
import os
import re
import secrets
import socket
import subprocess
import tempfile
import threading
import time
import urllib.parse
from pathlib import Path

assert os.environ["PGDATABASE"].startswith("zeta_rust_test_")
secret = secrets.token_hex(32)
pepper = secrets.token_hex(32)
calls = {}
paid = set()
today = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=7)).date().isoformat()


def db(statement):
    return subprocess.check_output(["psql", "-XAt", "-v", "ON_ERROR_STOP=1", "-c", statement], text=True).strip()


class Provider(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def reply(self, body, status=200):
        self.send_response(status)
        self.end_headers()
        self.wfile.write(json.dumps(body).encode())

    def do_GET(self):
        if self.path == "/v1/payment_methods":
            return self.reply({"data": [{"code": "qris", "type": "qr"},
                                        {"code": "va_bri", "type": "payment_code", "min_amount": 15000}]})
        key = self.path.split("payreq_")[1]
        self.invoice(key)

    def do_POST(self):
        assert self.path == "/v1/transactions" and not self.headers.get("Origin")
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        key = self.headers["Idempotency-Key"]
        assert body["external_id"] == key and "checkout" not in body
        assert len(body["payment_methods"]) == 1 and body["customer"]["email"] == "user@example.test"
        history = calls.setdefault(key, [])
        history.append(body)
        assert history[0] == body
        price = body["order_items"][0]["price"]
        if price > 1000000:
            assert body["delivery_terms_shown"] and body["delivery_date"] == today
        if price == 1000 and len(history) == 1:
            return self.reply({}, 503)
        if price==3100: return self.reply({"error":{"code":"verification_required"}},403)
        if price == 2000:
            return self.reply({"error": {"code": "payment_method_unavailable"}}, 422)
        self.invoice(key)

    def invoice(self, key):
        body = calls[key][0]
        price = body["order_items"][0]["price"]
        code = body["payment_methods"][0]
        if code != "qris":
            assert body["customer"]["name"] == "Jose Co"
        now = dt.datetime.now(dt.timezone.utc)
        self.reply(dict(id="payreq_"+key, external_id=key, currency="IDR", livemode=False,
                        amount=price+300, fee=300, net=price, fee_bearer="customer",
                        status="succeeded" if key in paid else "pending", payment_method=code,
                        payment={"qr_string":"TEST"} if code=="qris" else {"payment_code":"123456789"},
                        expires_at=(now+dt.timedelta(hours=1)).isoformat(), paid_at=now.isoformat()))


mock = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Provider)
threading.Thread(target=mock.serve_forever,daemon=True).start()
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
class Compute(http.server.BaseHTTPRequestHandler):
    tag=None
    creates=0
    error_vm=False
    deleted=[]
    def log_message(self,*args): pass
    def answer(self,data):
        self.send_response(200)
        self.end_headers()
        self.wfile.write(json.dumps(data).encode())
    def do_GET(self):
        path=urllib.parse.urlsplit(self.path).path
        vm=dict(id="vm2" if Compute.error_vm else "vm1",public_ip="192.0.2.90",status="ERROR" if Compute.error_vm else "ACTIVE",tags=[Compute.tag])
        if path=="/quota":
            self.answer({k+"_"+field:v for k in ("ram_mb","cpu_core","instance_count","disk_gb") for field,v in [("limit",2048),("usage",0)]})
        elif path=="/sshkeys": self.answer([])
        elif path=="/instances": self.answer(dict(items=[vm]))
        elif path in ("/instances/vm1","/instances/vm2"): self.answer(vm)
        else: self.send_error(404)
    def do_POST(self):
        data=json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if self.path.startswith("/sshkeys?"): self.answer(dict(id="key1"))
        elif self.path.startswith("/instances?"):
            Compute.tag=data["tags"]
            Compute.creates+=1
            self.send_error(503) # simulate a lost creation response
        else: self.send_error(404)
    def do_DELETE(self):
        Compute.deleted.append(urllib.parse.urlsplit(self.path).path)
        self.answer({})
compute=http.server.ThreadingHTTPServer(("127.0.0.1",0),Compute)
threading.Thread(target=compute.serve_forever,daemon=True).start()
web = "customer.example.test"
admin = "admin.example.test"


def request(path, data=None, cookie="", host=web, status=200, headers=None):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=60)
    payload = urllib.parse.urlencode(data) if isinstance(data, dict) else data
    h = {"Host":host, "Cookie":cookie}
    if isinstance(data, dict):
        h.update({"Origin":"https://"+host,"Content-Type":"application/x-www-form-urlencoded"})
    conn.request("POST" if data is not None else "GET",path,payload,h | (headers or {}))
    r = conn.getresponse()
    text = r.read().decode()
    assert r.status == status, (path,r.status,text[-250:])
    assert r.getheader("Cache-Control") == "no-store"
    return r, text


def wait(predicate):
    for _ in range(120):
        if predicate():
            return
        time.sleep(.1)
    raise AssertionError("Batas waktu pengujian terlampaui")


def event(key, kind, age=0, status=200):
    eid = "evt_"+kind.replace(".","_")+key
    raw = json.dumps({"id":eid,"type":kind,"livemode":False,"data":{
        "payment_request_id":"payreq_"+key,"external_id":key}}).encode()
    stamp = str(int(time.time())-age)
    sig = hmac.new(secret.encode(), stamp.encode()+b"."+raw, hashlib.sha256).hexdigest()
    request("/api/fintar/webhook",raw,status=status,headers={
        "Content-Type":"application/json","Fintar-Event-Id":eid,
        "Fintar-Signature-V1":f"t={stamp},v1={'0'*64},v1={sig}"})


def exercise():
    global proc
    password = os.environ["ADMIN_PASSWORD"]
    for path in ("/masuk", "/daftar"):
        response,body=request(path)
        assert "Masuk dengan Google" in body and "/assets/google.js" in body
        assert "identitytoolkit.googleapis.com" in response.getheader("Content-Security-Policy")
        assert response.getheader("Cross-Origin-Opener-Policy")=="same-origin-allow-popups"
    response,body=request("/masuk",host=admin)
    assert "google.js" not in body and "apis.google.com" not in response.getheader("Content-Security-Policy")
    request("/masuk/google",{"token":"invalid"},host=admin,status=403)
    email = "signup@example.test"
    for path in ["/daftar", "/lupa"]:
        request(path)
        request(path, {"email":email})
        challenge = db("select code_id from email_queue where email='signup@example.test' order by id desc limit 1")
        assert challenge
        mac = hmac.new(pepper.encode(), ("otp:"+challenge).encode(), hashlib.sha256).hexdigest()
        code = f"{int(mac[:12],16)%1000000:06d}"
        if os.getenv("ZETA_SCREENS"):
            wait(lambda: (sandbox/"message").exists() and code in (sandbox/"message").read_text())
        data = dict(email=email,password=secrets.token_hex(24),code=code,name="Ayu")
        request(path, data, status=303)
        request(path, data, status=400)
        if path == "/lupa":
            request("/akun",cookie=prior,status=303)
        r,_=request("/masuk",data,status=303)
        prior=r.getheader("Set-Cookie").split(";")[0]
        request("/akun",cookie=prior)
        db("update email_codes set created=now()-interval '2 minutes'")
    login = {"email":"user@example.test","password":password,"remember":"on"}
    r,_ = request("/masuk", login,status=303)
    token=r.getheader("Set-Cookie")
    assert all(s in token for s in ["SameSite=Lax","HttpOnly","Secure","Max-Age=2592000"])
    cookie=token.split(";")[0]
    for page in ["/","/game","/main/","/sesi","/voucher","/bantuan","/akun","/deposit","/paket","/cloud","/vps"]:
        _,text=request(page,cookie=cookie)
        assert not re.search(r"\b(ram|disk|cpu|vcpu|load|ip|provider|2fa|otp)\b",text,re.I)
    assert "5.678" in request("/deposit",cookie=cookie)[1]
    db("update tokens set expires=now()+interval '1 day' where uid=1")
    renewed,_=request("/akun",cookie=cookie)
    assert "SameSite=Lax" in renewed.getheader("Set-Cookie")
    db("insert into games(name) values('Tes katalog')")
    request("/game",{"id":1},cookie,status=303)
    assert 'Hapus dari favorit' in request("/game",cookie=cookie)[1]
    request("/main/",status=303)
    request("/main/ws/none",cookie=cookie,status=403)
    headers={"Origin":"https://"+web,"Content-Type":"application/json"}
    request("/main/api/start",json.dumps({"game":1,"profile":"Nokia 240x320"}),cookie,status=409,headers=headers)
    assert db("select count(*) from emulator_instances") == "0"
    for action in ("access","session"):
        request("/main/api/"+action,'{"id":"none"}',cookie,status=404,headers=headers)
    request("/admin",cookie=cookie,status=403)
    request("/",cookie=cookie,host=admin,status=303)
    request("/bantuan",{"text":"Tes"},cookie,status=403,headers={"Origin":"https://other.test"})
    request("/bantuan",{"text":"Tes bantuan"},cookie,status=303)
    assert "Tes bantuan" in request("/bantuan",cookie=cookie)[1]
    login["email"]="admin@example.test"
    r,_=request("/masuk",login,host=admin,status=303)
    root=r.getheader("Set-Cookie").split(";")[0]
    assert "Tes bantuan" in request("/admin",cookie=root,host=admin)[1]
    ticket=db("select id from support_tickets where uid=1 limit 1")
    reply=dict(action="answer",ticket=ticket,answer="Silakan coba kembali.")
    request("/admin",reply,cookie,status=403)
    request("/admin",reply,root,host=admin,status=303)
    request("/admin",reply,root,host=admin,status=409)
    assert reply["answer"] in request("/bantuan",cookie=cookie)[1]
    assert reply["answer"] not in request("/bantuan",cookie=prior)[1]
    request("/admin/audit.csv",cookie=cookie,status=403)
    assert "answer #" + ticket in request("/admin/audit.csv",cookie=root,host=admin)[1]
    assert "Sejak 2019" in request("/")[1]
    members="/admin/pelanggan"
    request(members,cookie=cookie,status=403)
    page=request(members+"?q=signup",cookie=root,host=admin)[1]
    assert email in page and "user@example.test" not in page
    uid=db("select id from users where email='signup@example.test'")
    def change(action, status=303,amount=5000,reason="Koreksi uji",key=None):
        return request(members,dict(id=uid,action=action,request=key or db("select gen_random_uuid()"),reason=reason,amount=amount),root,host=admin,status=status)
    change("credit",400,reason=" ")
    change("debit",409)
    key=db("select gen_random_uuid()")
    change("credit",key=key)
    change("credit",409,key=key)
    change("debit",amount=2000)
    assert db(f"select balance from users where id={uid}")=="3000"
    assert db(f"select count(*) from wallet_entries where uid={uid}")=="2"
    change("suspend")
    request("/akun",cookie=prior,status=303)
    change("resume")
    request("/akun",cookie=prior,status=303)
    assert "Koreksi uji" in request("/admin/audit.csv",cookie=root,host=admin)[1]
    request("/admin",dict(action="site",year=9999),root,host=admin,status=400)

    request("/admin",dict(action="site",title="Judul uji",announcement="Pengumuman uji",year=2024,contact="halo@example.test"),root,host=admin,status=303)
    assert "Sejak 2024" in request("/")[1]
    assert "Judul uji" in request("/")[1]
    assert "Pengumuman uji" in request("/",cookie=cookie)[1]
    assert db("select count(*) from audit_logs where action='site'")=="1"

    catalog="/admin/katalog"
    request(catalog,cookie=cookie,status=403)
    request(catalog,cookie=root,host=admin)
    jar_headers={"Origin":"https://"+admin}
    request("/admin/jar?title=Demo",b"bad",root,host=admin,status=400,headers=jar_headers)
    request("/admin/jar?title=Demo",b"PK\x03\x04META-INF/MANIFEST.MF",root,host=admin,status=201,headers=jar_headers)
    assert "Demo" in request("/game",cookie=cookie)[1]
    request(catalog,dict(id=2,active="false"),root,host=admin,status=303)
    assert "Demo" not in request("/game",cookie=cookie)[1]
    if os.getenv("ZETA_SCREENS"):
        from screens import capture
        capture({"/landing":request("/")[1],"/beranda":request("/",cookie=cookie)[1],
                 "/cloud":request("/cloud",cookie=cookie)[1],"/vps":request("/vps",cookie=cookie)[1],"/deposit":request("/deposit",cookie=cookie)[1],
                 "/paket":request("/paket",cookie=cookie)[1],"/admin":request("/admin",cookie=root,host=admin)[1]})

    def deposit(amount,method="qris",status=303):
        r,_=request("/deposit",dict(amount=amount,method=method,date=today),cookie,status=status)
        return (r.getheader("Location") or "").split("/")[-1]

    for n,m in [(999,"qris"),(14999,"va_bri"),(10000001,"qris"),(20000,"other")]:
        deposit(n,m,400)
    key=deposit(1000)
    assert deposit(1000)==key
    va=deposit(1200000,"va_bri")
    failed=deposit(2000)
    wait(lambda: len(calls.get(key,[]))==2 and va in calls and failed in calls)
    assert len(calls)==3
    wait(lambda: "Unduh QR" in request("/deposit/"+key,cookie=cookie)[1])
    request("/deposit/"+key,{},cookie,status=303)
    request("/deposit/"+db("select gen_random_uuid()"),{},cookie,status=404)
    assert "123456789" in request("/deposit/"+va,cookie=cookie)[1]
    assert "Gagal" in request("/deposit/"+failed,cookie=cookie)[1]
    for sig in ["", "t="+str(int(time.time()))+",v1="+"a"*64]:
        headers={"Content-Type":"application/json"}
        if sig:
            headers["Fintar-Signature-V1"]=sig
        request("/api/fintar/webhook",b"{}",status=401,headers=headers)
    event(key,"payment.paid",400,401)
    for kind in ["payment.updated","payment.expired","payment.failed","other"]:
        event(key,kind)
    paid.update([key,va])
    for k in (key,va):
        event(k,"payment.paid")
        event(k,"payment.paid")
    wait(lambda: db("select balance from users where id=1")=="1201000")
    assert db("select count(*) from payments")=="2"
    for view in ["pembayaran","sesi","webhook","kesehatan"]:
        request("/admin/"+view,cookie=cookie,status=403)
        monitor=request("/admin/"+view,cookie=root,host=admin)[1]
        assert 'hx-trigger="every 20s"' in monitor
        if view=="pembayaran": assert key in monitor
        if view=="webhook": assert "payment.paid" in monitor
    assert len(calls[failed])==1
    assert "Kebijakan refund" in request("/kebijakan")[1]
    deposit(3100)
    wait(lambda: "Akun Fintar belum terverifikasi" in request("/admin",cookie=root,host=admin)[1])
    deposit(3200,status=503)
    order=dict(request=secrets.token_hex(32),id=1,price=3000)
    with futures.ThreadPoolExecutor(2) as workers:
        list(workers.map(lambda _:request("/paket",order,cookie,status=303),range(2)))
    assert db("select balance from users where id=1")=="1198000"
    assert db("select count(*) from rental_periods")=="1"
    plans="/admin/paket"
    request(plans,cookie=cookie,status=403)
    assert "Harian" in request(plans,cookie=root,host=admin)[1]
    def edit(action,status=303,**data):
        return request(plans,dict(action=action,nonce=secrets.token_hex(32),**data),root,host=admin,status=status)
    edit("add",name="Paket uji",days=2,slots=2,price=4000)
    pid=db("select id from packages where name='Paket uji'")
    edit("price",id=pid,price=5000)
    assert "Rp5.000" in request("/paket",cookie=cookie)[1]
    edit("hide",id=pid)
    assert "Paket uji" not in request("/paket",cookie=cookie)[1]
    edit("issue",400,id=pid,count=2)
    edit("show",id=pid)
    edit("issue",400,id=pid,count=51)
    batch=dict(action="issue",nonce=secrets.token_hex(32),id=1,count=2)
    _,result=request(plans,batch,root,host=admin)
    request(plans,batch,root,host=admin,status=409)
    codes=re.findall(r"<code>([0-9a-f]{32})</code>",result)
    assert len(set(codes))==2 and db("select count(*) from rental_vouchers")=="2"
    voucher=codes[0]
    assert voucher not in request("/admin/audit.csv",cookie=root,host=admin)[1]
    request("/voucher",dict(text=voucher),cookie,status=303)
    request("/voucher",dict(text=voucher),cookie,status=409)
    assert db("select count(*) from rental_periods")=="2"
    before=db("select expires from subscriptions where uid=1")
    request("/paket",dict(request=secrets.token_hex(32),id=4,price=60000),cookie,status=303)
    assert db(f"select expires='{before}'::timestamptz+interval '720 hours' from subscriptions where uid=1")=="t"
    import base64,uuid
    old_balance=db("select balance from users where id=1")
    def manage(fields,status=303):
        request("/admin/vps",fields,root,host=admin,status=status)
    manage(dict(action="publish",region="Jakarta",capacity=2,plan=1))
    page=request("/vps",cookie=cookie)[1]
    assert "Jakarta" in page and "vCPU" not in page
    order=dict(id=str(uuid.uuid4()),plan=1,price=5000,region="Jakarta",terms="on",key="ssh-ed25519 "+base64.b64encode(bytes.fromhex("0000000b7373682d6564323535313900000020")+secrets.token_bytes(32)).decode())
    request("/vps",order,cookie,status=409)
    manage(dict(action="verify",uid=1))
    request("/vps",order,cookie,status=303)
    request("/vps",order,cookie,status=409)
    assert order["id"] in request("/admin/vps",cookie=root,host=admin)[1]
    manage(dict(action="refund",id=order["id"]))
    manage(dict(action="refund",id=order["id"]),409)
    assert db("select balance from users where id=1")==old_balance
    order["id"]=str(uuid.uuid4())
    request("/vps",order,cookie,status=303)
    manage(dict(action="activate",id=order["id"],ip="192.0.2.12",username="test"))
    assert "test@192.0.2.12" in request("/vps",cookie=cookie)[1]
    manage(dict(action="close",id=order["id"]),409)
    db("update vps_policy set hourly=6")
    order["id"]=str(uuid.uuid4())
    request("/vps",order,cookie,status=303)
    manage(dict(action="managed",id=order["id"]),409)
    request("/admin",dict(action="budget",cap=1000),root,host=admin,status=303)
    manage(dict(action="managed",id=order["id"]))
    manage(dict(action="managed",id=order["id"]),409)
    wait(lambda: "zeta@192.0.2.90" in request("/vps",cookie=cookie)[1])
    assert Compute.creates==1
    db("update vps_instances set expires=now()-interval '1 hour' where remote_id='vm1'")
    wait(lambda: db("select status from vps_instances where remote_id='vm1'")=="deleted")
    assert Compute.deleted==["/instances/vm1","/sshkeys/key1"]
    Compute.error_vm=True
    before_failure=db("select balance from users where id=1")
    order["id"]=str(uuid.uuid4())
    request("/vps",order,cookie,status=303)
    manage(dict(action="managed",id=order["id"]))
    wait(lambda: db("select status from vps_instances where remote_id='vm2'")=="deleted")
    assert db("select balance from users where id=1")==before_failure
    assert db(f"select status from vps_orders where id='{order['id']}'")=="refunded"
    stock=dict(product=1,login="tester",secret="test-secret",instructions="Uji",password=password)
    request("/admin/cloud",stock,root,host=admin,status=303)
    assert "test-secret" not in db("select secret::text from account_stock")
    assert "DigitalOcean" in request("/cloud",cookie=cookie)[1]
    cloud=dict(id=str(uuid.uuid4()),product=1,price=25000,terms="on")
    request("/cloud",cloud,cookie,status=303)
    request("/cloud",cloud,cookie,status=409)
    request("/cloud",dict(cloud,id=str(uuid.uuid4())),cookie,status=409)
    access=dict(id=cloud["id"],password=password)
    request("/cloud/akses",dict(access,password="wrong"),cookie,status=403)
    assert "test-secret" in request("/cloud/akses",access,cookie)[1]
    db("insert into game_versions(id,game) values(99,1)")
    db("insert into game_files(version,jar) values(99,decode('504b0304','hex'))")
    db("update games set current_id=99,needs_network=true where id=1")
    headers={"Origin":"https://"+web,"Content-Type":"application/json"}
    def launch(status):
        return request("/main/api/start",json.dumps({"game":1,"profile":"Nokia 240x320"}),cookie,status=status,headers=headers)[1]
    launch(422)
    db("update games set needs_network=false where id=1")
    region="00000000-0000-4000-8000-000000000001"
    db(f"insert into emulator_regions(id,name,max_instances) values('{region}','Jakarta',1)")
    payload=json.dumps(dict(game=1,profile="Nokia 240x320",region=region))
    remote=json.loads(request("/main/api/start",payload,cookie,headers=headers)[1])
    assert (sandbox/"worker").read_text().strip()=="zeta-"+region
    request("/main/api/session",json.dumps(remote),cookie,headers=headers)
    request("/admin/region",dict(name="Medan",capacity=3),cookie,status=403)
    request("/admin/region",dict(name="Medan",capacity=3),root,host=admin,status=303)
    assert "Medan" in request("/admin/katalog",cookie=root,host=admin)[1]
    request("/admin/region",dict(id=region,draining="true"),root,host=admin,status=303)
    request("/main/api/start",payload,cookie,status=409,headers=headers)
    (sandbox/"fail").touch()
    launch(503)
    assert db("select count(*) from emulator_instances where ended is null")=="0"
    (sandbox/"fail").unlink()
    session=json.loads(launch(200))
    if os.getenv("ZETA_SCREENS"):
        # Only this disposable database shadows now(). The actual lease stays unchanged.
        for hour in range(1,25):
            db(f"update fixture.clock set hours={hour}")
            request("/main/api/access",json.dumps(session),cookie,headers=headers)
        assert db("select extract(epoch from now()-pg_catalog.now())::int")=="86400"
        db("update fixture.clock set hours=24*34")
        request("/main/api/access",json.dumps(session),cookie,status=303,headers=headers)
        db("update fixture.clock set hours=0")
    launch(409)
    assert session["id"] in request("/main/",cookie=cookie)[1]
    request("/main/api/access",json.dumps(session),cookie,headers=headers)
    request("/main/api/session",json.dumps(session),cookie,headers=headers)
    request("/main/api/access",json.dumps(session),cookie,status=404,headers=headers)
    assert db("select count(*) from emulator_instances where ended is null")=="0"
    assert f'data-restart="{session["id"]}"' in request("/main/",cookie=cookie)[1]
    name="zeta-"+session["id"]
    volume=sandbox/("volume-"+name)
    assert volume.exists()
    volume.rename(sandbox/"saved-volume")
    request("/main/api/restart",json.dumps(session),cookie,status=503,headers=headers)
    assert db("select count(*) from emulator_instances where ended is null")=="0"
    (sandbox/"saved-volume").rename(volume)
    (sandbox/"occupied").write_text(name)
    request("/main/api/restart",json.dumps(session),cookie,status=409,headers=headers)
    assert (sandbox/"occupied").exists()
    (sandbox/"occupied").unlink()

    # Another customer's valid session cannot claim this volume.
    other_uid=int(uid)
    db(f"insert into subscriptions(uid,expires,slots,name) values({other_uid},now()+interval '1 day',1,'Lain')")
    other_token=secrets.token_hex(32)
    db(f"insert into tokens(token,uid,expires) values('{hashlib.sha256(other_token.encode()).hexdigest()}',{other_uid},now()+interval '1 day')")
    request("/main/api/restart",json.dumps(session),"customer="+other_token,status=409,headers=headers)
    db(f"update emulator_instances set created=now()-interval '2 days' where id='{session['id']}'")
    def restart(_):
        try:
            return json.loads(request("/main/api/restart",json.dumps(session),cookie,status=200,headers=headers)[1])["id"]
        except AssertionError as error:
            assert error.args[0][1]==409,error
            return "busy"
    with futures.ThreadPoolExecutor(2) as workers:
        assert sorted(workers.map(restart,range(2)))==sorted([session["id"],"busy"])
    assert volume.exists()
    # A fresh server sweep must use the latest start time, not the old creation date.
    missing_dates=db("select gen_random_uuid()")
    db(f"update users set suspended=true where id={other_uid}; insert into emulator_instances(id,uid,state,created,started) values('{missing_dates}',{other_uid},'Online',null,null)")
    proc.terminate()
    proc.wait(timeout=5)
    race_uid=db("insert into users(name,email,email_verified_at) values('Uji race','race@example.test',now()) returning id").splitlines()[0]
    race_id=db("select gen_random_uuid()")
    db(f"insert into subscriptions(uid,expires,slots,name) values({race_uid},now()-interval '1 minute',1,'Lama'); insert into emulator_instances(id,uid,state,started) values('{race_id}',{race_uid},'Online',now()-interval '3 minutes')")
    race_name="zeta-"+race_id
    (sandbox/race_name).touch()
    (sandbox/"occupied").write_text(race_name)
    locker=subprocess.Popen(["psql","-Xq","-v","ON_ERROR_STOP=1","-c",
        f"begin; select id from emulator_instances where id='{race_id}' for update; select pg_sleep(8); update subscriptions set expires=now()+interval '1 day' where uid={race_uid}; commit"],
        env=dict(os.environ,PGAPPNAME="zeta_restart_race"),stdout=subprocess.DEVNULL)
    wait(lambda: db("select count(*) from pg_stat_activity where application_name='zeta_restart_race' and wait_event='PgSleep'")=="1")
    proc=subprocess.Popen(proc.args,env=portal_env)
    wait(ready)
    wait(lambda: db("select count(*) from pg_stat_activity where pg_blocking_pids(pid) && array(select pid from pg_stat_activity where application_name='zeta_restart_race')")!="0")
    assert locker.wait(timeout=12)==0
    wait(lambda: db(f"select state from emulator_instances where id='{missing_dates}'")=="Stopped")
    time.sleep(.5)
    assert db(f"select state from emulator_instances where id='{race_id}' and ended is null")=="Online"
    assert (sandbox/race_name).exists()
    (sandbox/"occupied").unlink()
    db(f"update emulator_instances set ended=now(),state='Stopped' where id='{race_id}'")
    assert db(f"select state from emulator_instances where id='{session['id']}' and ended is null")=="Online"
    request("/main/api/access",json.dumps(session),cookie,headers=headers)
    locker=subprocess.Popen(["psql","-Xq","-v","ON_ERROR_STOP=1","-c",
        f"begin; select id from emulator_instances where id='{session['id']}' for update; select pg_sleep(8); update emulator_instances set started=started+interval '1 second' where id='{session['id']}'; commit"],
        env=dict(os.environ,PGAPPNAME="zeta_stop_race"),stdout=subprocess.DEVNULL)
    wait(lambda: db("select count(*) from pg_stat_activity where application_name='zeta_stop_race' and wait_event='PgSleep'")=="1")
    with futures.ThreadPoolExecutor(1) as workers:
        pending=workers.submit(request,"/main/api/session",json.dumps(session),cookie,status=409,headers=headers)
        wait(lambda: db("select count(*) from pg_stat_activity where pg_blocking_pids(pid) && array(select pid from pg_stat_activity where application_name='zeta_stop_race')")!="0")
        assert locker.wait(timeout=12)==0
        pending.result(timeout=5)
    assert db(f"select state from emulator_instances where id='{session['id']}' and ended is null")=="Online"
    assert (sandbox/name).exists()
    request("/main/api/session",json.dumps(session),cookie,headers=headers)
    assert db("select count(*) from emulator_instances where ended is null")=="0"
    assert volume.exists()
    print("Sesi dengan Docker tiruan: jaringan, gagal mulai, kuota, akses dan berhenti lulus.")
    new_password=secrets.token_hex(20)
    request("/akun/sandi",dict(current="wrong",password=new_password),cookie,status=400)
    request("/akun/sandi",dict(current=password,password=new_password),cookie,status=303)
    request("/akun",cookie=cookie,status=303)
    request("/masuk",dict(email="user@example.test",password=password),status=401)
    r,_=request("/masuk",dict(email="user@example.test",password=new_password),status=303)
    cookie=r.getheader("Set-Cookie").split(";")[0]
    request("/keluar",{},cookie,status=303)
    request("/",cookie=cookie,status=200)
    request("/akun",cookie=cookie,status=303)
    print("Login, host, Origin, navigasi, tiket, deposit, retry, webhook, saldo dan pembelian paralel lulus.")

def ready():
    try:
        request("/api/health")
        return True
    except OSError:
        return False


def measure(pid):
    def usage():
        ticks = Path(f"/proc/{pid}/stat").read_text().split()
        return (int(ticks[13])+int(ticks[14]))/os.sysconf("SC_CLK_TCK")

    base = usage()
    start = time.monotonic()
    with futures.ThreadPoolExecutor(50) as workers:
        list(workers.map(lambda _:request("/"),range(50)))
    elapsed=time.monotonic()-start
    print(f"50 GET /: {elapsed*1000:.0f} ms, CPU {usage()-base:.2f} detik proses")


# This executable exists only inside the temporary child PATH, never for slot-recovery.sh.
temp=tempfile.TemporaryDirectory()
sandbox=Path(temp.name)
fake=sandbox/"docker"
fake.write_text("""#!/bin/bash
set -eu
cd "$(dirname "$0")"
case $1 in
  ps)
    if [[ ${2:-} == --format ]]; then
      for active in zeta-*; do if [[ -f $active ]]; then echo "$active"; fi; done
    fi
    if [[ -e occupied ]]; then cat occupied; fi ;;
  volume) [[ $2 == inspect && -e volume-$3 ]] ;;
  create)
    env | sed -n "s/^DOCKER_CONTEXT=//p" > worker
    for option in --network=none --read-only --cap-drop=ALL --user=12001:12001 --security-opt=no-new-privileges --memory=512m --pids-limit=128 --cpus=1; do
      [[ " $* " == *" $option "* ]] || exit 1
    done
    [[ ! -e fail ]]
    args=("$@")
    for ((i=0;i<${#args[@]};i++)); do
      if [[ ${args[$i]} == -v ]]; then
        ((i+=1))
        touch "volume-${args[$i]%%:*}"
      fi
    done
    ;;
  start)
    read -r password
    [[ ${#password} == 8 ]]
    [[ $(wc -c) == 4 ]]
    touch "$3"
    for i in {1..600}; do [[ -e $3 ]] || exit 0; sleep .1; done
    ;;
  exec) [[ -e $2 ]] ;;
  rm) rm -f -- "$3" ;;
  *) exit 1 ;;
esac
""")
fake.chmod(0o700)
mailer=sandbox/"sendmail"
mailer.write_text('#!/bin/bash\ncat > "$(dirname "$0")/message"\n')
mailer.chmod(0o700)
if os.getenv("ZETA_SCREENS"):
    db("""create schema fixture;
        create table fixture.clock as select 0 as hours;
        create function fixture.now() returns timestamptz language sql stable as
        $$select pg_catalog.now()+hours*interval '1 hour' from fixture.clock$$;
        do $$begin execute format('alter database %I set search_path=fixture,pg_catalog,public',current_database()); end$$""")
start=time.monotonic()
portal_env=dict(os.environ,FIREBASE_PROJECT_ID="sample",VITE_FIREBASE_PROJECT_ID="sample",
    VITE_FIREBASE_APP_ID="1:1:web:demo",VITE_FIREBASE_AUTH_DOMAIN="sample.firebaseapp.com",
    VITE_FIREBASE_API_KEY="demo",ZETA_CIVO_FIXTURE_PORT=str(compute.server_port),CIVO_REGION="Jakarta",CIVO_ORDER_CENTS="500",CIVO_PLAN="1",CIVO_NETWORK="test",CIVO_FIREWALL="test",CIVO_SIZE="test",CIVO_IMAGE="test",VPS_SECRET_KEY="AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",ZETA_WORKERS="00000000-0000-4000-8000-000000000001",
    ZETA_SENDMAIL=str(mailer),PATH=str(sandbox)+os.pathsep+os.environ["PATH"],PLAYER_SECRET=secrets.token_hex(32),
    WEB_HOST=web,ADMIN_HOST=admin,SITE_FOUNDED_YEAR="2019",PORT=str(port),ZETA_FIXTURE_PORT=str(mock.server_port),
    EMAIL_PEPPER=pepper, FINTAR_WEBHOOK_SECRET_TEST=secret)
proc=subprocess.Popen(["server/target/debug/zetavnc-port","portal"],env=portal_env)
try:
    wait(ready)
    rss=re.search(r"VmRSS:.*",Path(f"/proc/{proc.pid}/status").read_text())[0]
    print(f"Siap dalam {(time.monotonic()-start)*1000:.0f} ms, {rss}")
    measure(proc.pid)
    exercise()
    if os.getenv("ZETA_SCREENS"):
        proc.terminate()
        proc.wait(timeout=5)
        db("insert into emulator_instances(id,uid,state,started) values(gen_random_uuid(),1,'Online',now()-interval '1 day')")
        with subprocess.Popen(proc.args,env=portal_env) as restarted:
            try:
                wait(ready)
                wait(lambda: db("select count(*) from emulator_instances where ended is null")=="0")
            finally:
                restarted.terminate()
finally:
    proc.terminate()
    proc.wait(timeout=5)
    mock.shutdown()
    temp.cleanup()
