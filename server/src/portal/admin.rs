use super::*;
pub(super) fn only(u: &User) -> Result<()> {
    if u.admin {
        Ok(())
    } else {
        Err(Error(403, "Khusus admin"))
    }
}
pub(super) async fn panel(State(app): State<App>, Extension(u): Extension<User>) -> Result<Markup> {
    only(&u)?;
    let db = &app.db;
    let tickets = sqlx::query_as::<_,(i32,i32,String)>("select id,uid,question from support_tickets where answer is null order by created limit 50").fetch_all(db).await?;
    let hooks=sqlx::query_as::<_,(String,String,String,String)>("select event,event_type,coalesce(outcome,'–'),to_char(received at time zone 'Asia/Jakarta','DD Mon HH24:MI') from payment_webhooks where event_type is not null order by received desc limit 50").fetch_all(db).await?;
    let payments = sqlx::query_as::<_, (String, String, String)>(
        "select id::text,method,status from invoices order by created desc limit 50",
    )
    .fetch_all(db)
    .await?;
    let (title, contact, announcement, year) =
        sqlx::query_as::<_, (String, String, String, Option<i32>)>(
            "select headline,contact,announcement,founded_year from portal_content",
        )
        .fetch_one(db)
        .await?;
    let (active,used,revenue)=sqlx::query_as::<_,(i64,i64,String)>("select (select count(distinct uid) from tokens where expires>now()),(select count(*) from emulator_instances where ended is null),coalesce(sum(amount),0)::text from payments where (paid at time zone 'Asia/Jakarta')::date=(now() at time zone 'Asia/Jakarta')::date").fetch_optional(db).await?.unwrap_or_default();
    Ok(page(
        "Administrasi",
        html! {h1{"Ringkasan"}a.btn href="/admin/cloud"{"Akun cloud"}a.btn href="/admin/vps"{"VPS"}a.btn href="/admin/katalog"{"Katalog dan sesi"}a.btn href="/admin/pelanggan"{"Kelola pelanggan"}a.btn href="/admin/paket"{"Paket dan voucher"}div.grid{article.card{"Pengguna aktif "strong{(active)}}article.card{"Sesi aktif "strong{(used)}}article.card{"Pembayaran hari ini "strong{(rupiah(revenue))}}}
        form method="post"{button name="action" value="slots"{"Rekonsiliasi slot"}}
        h2{"Status webhook"}@if hooks.is_empty(){p.card{"Belum ada event terverifikasi."}}
        @for (id,kind,state,date) in hooks{form.card.row method="post"{(date)" WIB · "(kind)" · "(state)code{(id)}input type="hidden" name="event" value=(id);button name="action" value="retry"{"Proses ulang"}}}
        h2{"Pembayaran"}@for (id,method,state) in payments{p.card{code{(id)}" · "(method)" · "(state)}}
        h2{"Tiket bantuan"}
        @if tickets.is_empty(){p.card{"Semua tiket sudah dijawab."}}
        @for (id,uid,question) in tickets {
            form.card method="post"{
                strong{"Tiket #"(id)" · Pelanggan #"(uid)}
                p{(question)}
                input type="hidden" name="ticket" value=(id);
                label{"Balasan" textarea required maxlength="1500" name="answer"{}}
                button name="action" value="answer"{"Kirim balasan"}
            }
        }
        a.btn href="/admin/audit.csv"{"Unduh audit CSV · 5.000 aksi terakhir"}
        h2{"Konten situs"}form.card method="post"{label{"Judul" input name="title" required maxlength="100" value=(title);}label{"Kontak" input name="contact" value=(contact);}label{"Tahun berdiri" input type="number" name="year" min="1900" max=(current_year()) placeholder=(default_year().map(|y|y.to_string()).unwrap_or("Otomatis".into())) value=(year.map(|y|y.to_string()).unwrap_or_default());}label{"Pengumuman" textarea name="announcement"{(announcement)}}button name="action" value="site"{"Simpan"}}
        form method="post" action="/keluar"{button{"Keluar dari semua perangkat"}}},
    ))
}
#[derive(Deserialize)]
pub(super) struct Change {
    action: String,
    ticket: Option<i32>,
    answer: Option<String>,
    event: Option<String>,
    title: Option<String>,
    contact: Option<String>,
    announcement: Option<String>,
    year: Option<String>,
}
pub(super) async fn change(
    State(app): State<App>,
    Extension(u): Extension<User>,
    Form(c): Form<Change>,
) -> Result {
    only(&u)?;
    let mut tx = app.db.begin().await?;
    let mut audit = c.action.clone();
    match c.action.as_str(){
 "answer"=>{
    let id=c.ticket.ok_or(Error(400,"Pilih tiket"))?;
    let answer=c.answer.as_deref().unwrap_or_default().trim();
    if answer.is_empty() || answer.chars().count()>1500 {return Err(Error(400,"Isi balasan hingga 1.500 karakter"))}
    let uid:i32=sqlx::query_scalar("update support_tickets set answer=$1 where id=$2 and answer is null returning uid").bind(answer).bind(id).fetch_optional(&mut *tx).await?.ok_or(Error(409,"Tiket sudah dijawab atau tidak ditemukan"))?;
    sqlx::query("insert into notifications(uid,message) values($1,$2)").bind(uid).bind(format!("Tiket #{id} sudah dijawab. Buka Bantuan untuk melihat balasan.")).execute(&mut *tx).await?;
    audit=format!("answer #{id}");
 },
 "site"=>{
 let year=match c.year.as_deref().map(str::trim){
    None|Some("")=>None,
    Some(v)=>Some(parse_year(v).ok_or(Error(400,"Tahun berdiri tidak valid"))?)
 };
 sqlx::query("update portal_content set headline=$1,contact=$2,announcement=$3,founded_year=$4").bind(c.title).bind(c.contact).bind(c.announcement).bind(year).execute(&mut *tx).await?;},
 "slots"=>{slots::reconcile(&app.db).await.map_err(|_|Error(503,"Docker tidak dapat diperiksa"))?;},
 "retry"=>{if sqlx::query("update invoices i set payment_poll_attempt_at=null,webhook_due=w.event from payment_webhooks w where w.invoice=i.id and w.event=$1 and w.event_type in ('payment.paid','payment.expired','payment.failed') and i.livemode=w.livemode and i.gateway='fintar' and i.status<>'PAID' and i.webhook_due is null").bind(c.event).execute(&mut *tx).await?.rows_affected()==0{return Err(Error(409,"Pembayaran sudah diproses atau tidak dapat diulang."))}},
 _=>return Err(Error(400,"Aksi tidak tersedia"))
 }
    sqlx::query("insert into audit_logs(aid,action) values($1,$2)")
        .bind(u.id)
        .bind(audit)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(Redirect::to("/admin").into_response())
}

fn current_year() -> i32 {
    use chrono::Datelike;
    (chrono::Utc::now() + chrono::Duration::hours(7)).year()
}
fn parse_year(s: &str) -> Option<i32> {
    s.trim()
        .parse()
        .ok()
        .filter(|year| (1900..=current_year()).contains(year))
}
pub(super) fn default_year() -> Option<i32> {
    env::var("SITE_FOUNDED_YEAR")
        .ok()
        .as_deref()
        .and_then(parse_year)
}

pub(super) async fn export(State(app): State<App>, Extension(u): Extension<User>) -> Result {
    only(&u)?;
    let rows=sqlx::query_as::<_,(i32,Option<i32>,String,String)>(
        "select id,aid,coalesce(action,''),to_char(created at time zone 'Asia/Jakarta','YYYY-MM-DD HH24:MI:SS') from audit_logs order by id desc limit 5000"
    ).fetch_all(&app.db).await?;
    let mut csv = String::from("ID,Admin,Waktu WIB,Aksi\r\n");
    for (id, admin, action, date) in rows {
        let admin = admin.map(|x| x.to_string()).unwrap_or_default();
        // Prefix legacy free text so spreadsheets never treat it as a formula.
        let text = action.replace('"', "\"\"").replace(['\r', '\n'], " ");
        csv.push_str(&format!("{id},{admin},{date},\"Aksi: {text}\"\r\n"));
    }
    sqlx::query("insert into audit_logs(aid,action) values($1,'export csv')")
        .bind(u.id)
        .execute(&app.db)
        .await?;
    Ok((
        [
            (header::CONTENT_TYPE, "text/csv; charset=utf-8"),
            (
                header::CONTENT_DISPOSITION,
                "attachment; filename=audit.csv",
            ),
        ],
        csv,
    )
        .into_response())
}
