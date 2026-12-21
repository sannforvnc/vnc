import http.client, json, os, secrets, socket, subprocess, time
from pathlib import Path
from urllib.parse import urlencode
from ops import ROLE,run,sql

def portal():
    db="zeta_rust_test_gate_"+secrets.token_hex(8)
    run("runuser","-u","postgres","--","createdb","-O",ROLE,db)
    proc=None
    instance=None
    try:
        password=secrets.token_hex(24)
        with socket.socket() as sock:
            sock.bind(("127.0.0.1",0))
            port=sock.getsockname()[1]
        host=f"127.0.0.1:{port}"
        env=dict(PATH=os.environ["PATH"],PGDATABASE=db,ADMIN_EMAIL="probe@example.test",ADMIN_PASSWORD=password,
                 PORT=str(port),WEB_HOST=host,ADMIN_HOST="admin.example.test",PLAYER_SECRET=secrets.token_hex(32))
        def command(*args):
            return ["runuser","-u",ROLE,"-G","docker","--","./zetavnc-port",*args]
        subprocess.run(command("migrate","database/migrations"),env=env,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        del env["ADMIN_PASSWORD"]
        sql("""insert into users(name,email,hash,email_verified_at) select 'Probe',email,hash,now() from admins;
        insert into subscriptions(uid,expires,slots,name) values(1,now()+interval '1 day',1,'Probe');
        insert into games(name) values('Probe');
        insert into game_versions(id,game) values(99,1);
        insert into game_files(version,jar) values(99,decode('%s','hex'));
        update games set current_id=99"""%Path("fixtures/probe.jar").read_bytes().hex(),db)
        proc=subprocess.Popen(command("portal"),env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        cookie=""
        def request(path,body=None,status=200):
            conn=http.client.HTTPConnection("127.0.0.1",port,timeout=70)
            headers={"Origin":"http://"+host,"Cookie":cookie,"Content-Type":"application/json"}
            if path=="/masuk":
                headers["Content-Type"]="application/x-www-form-urlencoded"
                body=urlencode(body)
            elif body is not None:
                body=json.dumps(body)
            conn.request("POST" if body else "GET",path,body,headers)
            response=conn.getresponse()
            content=response.read()
            conn.close()
            if response.status!=status:
                raise RuntimeError(path)
            return response.getheader("Set-Cookie") if path=="/masuk" else content
        for _ in range(50):
            try:
                request("/api/health")
                break
            except OSError:
                time.sleep(.2)
        issued=request("/masuk",dict(email="probe@example.test",password=password,remember="on"),303)
        if "Max-Age=2592000" not in issued:
            raise ValueError()
        cookie=issued.split(";")[0]
        request("/akun")
        print("PASS login + sesi persist",flush=True)
        instance=json.loads(request("/main/api/start",dict(game=1,profile="Nokia 240x320")))["id"]
        request("/main/api/access",dict(id=instance))
        request("/main/api/session",dict(id=instance))
        if sql("select count(*) from emulator_instances where ended is null",db)!="0":
            raise ValueError()
    finally:
        if proc:
            proc.terminate()
            proc.wait(timeout=10)
        if instance:
            subprocess.run(["docker","rm","-f","zeta-"+instance],capture_output=True)
            subprocess.run(["docker","volume","rm","zeta-"+instance],capture_output=True)
        run("runuser","-u","postgres","--","dropdb","--force",db)
