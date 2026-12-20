use super::*;
fn only(u: &User) -> Result<()> {
    if u.admin {
        Ok(())
    } else {
        Err(Error(403, "Khusus admin"))
    }
}
pub(super) async fn panel(State(app): State<App>, Extension(u): Extension<User>) -> Result<Markup> {
    only(&u)?;
    let db = &app.db;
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
        html! {h1{"Ringkasan"}div.grid{article.card{"Pengguna aktif "strong{(active)}}article.card{"Sesi aktif "strong{(used)}}article.card{"Pembayaran hari ini "strong{(rupiah(revenue))}}}
        form method="post"{button name="action" value="slots"{"Rekonsiliasi slot"}}
        h2{"Status webhook"}@if hooks.is_empty(){p.card{"Belum ada event terverifikasi."}}
        @for (id,kind,state,date) in hooks{form.card.row method="post"{(date)" WIB · "(kind)" · "(state)code{(id)}input type="hidden" name="event" value=(id);button name="action" value="retry"{"Proses ulang"}}}
        h2{"Pembayaran"}@for (id,method,state) in payments{p.card{code{(id)}" · "(method)" · "(state)}}
        h2{"Konten situs"}form.card method="post"{label{"Judul" input name="title" required maxlength="100" value=(title);}label{"Kontak" input name="contact" value=(contact);}label{"Tahun berdiri" input type="number" name="year" min="1900" max="9999" value=(year.map(|y|y.to_string()).unwrap_or_default());}label{"Pengumuman" textarea name="announcement"{(announcement)}}button name="action" value="site"{"Simpan"}}
        form method="post" action="/keluar"{button{"Keluar dari semua perangkat"}}},
    ))
}
#[derive(Deserialize)]
pub(super) struct Change {
    action: String,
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
    match c.action.as_str(){
 "site"=>{sqlx::query("update portal_content set headline=$1,contact=$2,announcement=$3,founded_year=$4").bind(c.title).bind(c.contact).bind(c.announcement).bind(c.year.and_then(|y|y.parse::<i32>().ok())).execute(&mut *tx).await?;},
 "slots"=>{slots::reconcile(&app.db).await.map_err(|_|Error(503,"Docker tidak dapat diperiksa"))?;},
 "retry"=>{if sqlx::query("update invoices i set payment_poll_attempt_at=null,webhook_due=w.event from payment_webhooks w where w.invoice=i.id and w.event=$1 and w.event_type in ('payment.paid','payment.expired','payment.failed') and i.livemode=w.livemode and i.gateway='fintar' and i.status<>'PAID' and i.webhook_due is null").bind(c.event).execute(&mut *tx).await?.rows_affected()==0{return Err(Error(409,"Pembayaran sudah diproses atau tidak dapat diulang."))}},
 _=>return Err(Error(400,"Aksi tidak tersedia"))
 }
    sqlx::query("insert into audit_logs(aid,action) values($1,$2)")
        .bind(u.id)
        .bind(c.action)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(Redirect::to("/admin").into_response())
}
