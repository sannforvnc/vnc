"""Root timer: only fixed messages leave the host."""
import datetime, os, secrets, shutil, subprocess, sys
from pathlib import Path
from urllib.request import urlopen
from urllib.parse import urlencode

ROLE=os.getenv("ZETA_DB_ROLE","zrust")

def run(*args):
    return subprocess.check_output(args,text=True,stderr=subprocess.DEVNULL).strip()

def sql(query,db=None):
    return run("runuser","-u",ROLE,"--","psql","-XAtq","-v","ON_ERROR_STOP=1","-d",db or os.environ["PGDATABASE"],"-c",query)

def backup(restore):
    archive=run("runuser","-u",ROLE,"--","env","PGDATABASE="+os.environ["PGDATABASE"],"bash","scripts/recovery.sh","backup","/opt/zeta-rust/backups")
    if restore:
        db="zeta_restore_"+secrets.token_hex(10)
        run("runuser","-u","postgres","--","createdb","-O",ROLE,db)
        try:
            run("runuser","-u",ROLE,"--","pg_restore","--single-transaction","--no-owner","--no-privileges","-d",db,archive)
            if sql("select count(*) from migrations",db)!=sql("select count(*) from migrations"):
                raise ValueError()
            sql("select count(*) from users",db)
        finally:
            run("runuser","-u","postgres","--","dropdb",db)

def notify(message):
    token=os.getenv("TELEGRAM_BOT_TOKEN")
    chat=os.getenv("TELEGRAM_CHAT_ID")
    if not token or not chat:
        return False
    try:
        with urlopen("https://api.telegram.org/bot"+token+"/sendMessage",
                     urlencode(dict(chat_id=chat,text="ZetaVNC: "+message)).encode(),timeout=8) as response:
            return response.status==200
    except Exception:
        return False

def monitor():
    now=datetime.date.today()
    root=Path("/etc/zeta-rust")
    for fmt in ("%G-%V","%F"):
        stamp=root/("last-"+fmt)
        if not stamp.exists() or stamp.read_text()!=now.strftime(fmt):
            backup(fmt=="%G-%V")
            stamp.write_text(now.strftime(fmt))
            (root/"last-%F").write_text(now.strftime("%F"))
    mem={k:int(v.split()[0]) for k,v in (line.split(':') for line in Path('/proc/meminfo').read_text().splitlines())}
    disk=shutil.disk_usage("/opt")
    checks={"Disk di atas 90%":disk.free<disk.total*.1,"RAM di atas 90%":mem["MemAvailable"]<mem["MemTotal"]*.1,
        "Webhook gagal":sql("select exists(select from payment_webhooks where outcome='retry')")=="t",
        "Sesi gagal dimulai":sql("select exists(select from emulator_instances where state='Error' and ended>now()-interval '10 minutes')")=="t"}
    for label,bad in checks.items():
        if bad:
            sql(f"insert into portal_alerts(kind) values('{label}') on conflict(kind) do update set pending=true")
    for label in list(checks)+["Batas biaya Civo tercapai"]:
        if sql(f"select exists(select from portal_alerts where kind='{label}' and pending and (last_sent is null or last_sent<now()-interval '30 minutes'))")=="t" and notify(label):
            sql(f"update portal_alerts set pending=false,last_sent=now() where kind='{label}'")

if __name__=="__main__":
    if sys.argv[1:]==["failed"]:
        notify("Selftest gagal, periksa log lokal.")
    else:
        try:
            monitor()
        except Exception:
            notify("Periksa backup, restore dan monitor.")
            sys.exit(1)
