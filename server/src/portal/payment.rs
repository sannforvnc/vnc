use super::*;
use serde_json::Value;

pub(super) async fn deposit(
    State(app): State<App>,
    Extension(u): Extension<User>,
) -> Result<Markup> {
    let uid = customer(&u)?;
    let history=sqlx::query_as::<_,(String,String,String,String)>("select id::text,method,plan->>'price',status from invoices where uid=$1 and kind='topup' and gateway='fintar' order by created desc limit 50").bind(uid).fetch_all(&app.db).await?;
    let blocked = sqlx::query_scalar::<_, bool>("select verification from portal_ops")
        .fetch_one(&app.db)
        .await?;
    let methods = if blocked {
        vec![]
    } else if let Some(api) = &app.api {
        app.catalog.list(api, &app.db).await
    } else {
        vec![]
    };
    Ok(page(
        "Deposit",
        html! {(menu())h1{"Deposit saldo"}@if app.api.as_ref().is_some_and(|api|!api.live()){p.card{"Sandbox · hanya pembayaran simulasi."}}
        @if methods.is_empty(){p.card{"Pembayaran belum terhubung. " a href="/deposit"{"Coba lagi"}}}
        @else{form.card #deposit method="post"{
        h2{"1. Nominal"}div.row{@for n in [10000,25000,50000,100000]{button type="button" data-amount=(n){(rupiah(n))}}}
        label{"Jumlah rupiah" input #amount type="number" min="1000" max="10000000" required name="amount" value="25000";}
        h2{"2. Metode pembayaran"}div.grid{@for m in methods{label.choice{input required type="radio" name="method" data-min=(m.min) data-max=(m.max) value=(m.code);
        (m.label())p{"Minimal "(rupiah(m.min))}}}}
        h2{"3. Ringkasan"}output #total aria-live="polite" data-bearer=(app.bearer) data-va=(app.minutes){}
        p{"Pengiriman saldo digital: "(checkout::today())" WIB setelah pembayaran terkonfirmasi. VA tidak bisa di-refund."}
        input type="hidden" name="date" value=(checkout::today());button{"Buat pembayaran"}
        }}
        h2{"Riwayat deposit"}@if history.is_empty(){p.card{"Belum ada deposit."}}
        @for (id,method,amount,status) in history{a.card.row href=(format!("/deposit/{id}")){strong{(rupiah(amount))}(method.replace("qris_v2","QRIS"))" · "(label(&status))}}
        },
    ))
}
fn label(s: &str) -> &'static str {
    match s {
        "PAID" => "Lunas",
        "FAILED" => "Gagal",
        "EXPIRED" => "Kedaluwarsa",
        "PENDING" => "Menunggu pembayaran",
        _ => "Sedang diproses",
    }
}
#[derive(Deserialize)]
pub(super) struct Deposit {
    method: String,
    amount: i32,
    date: String,
}
pub(super) async fn deposit_post(
    State(app): State<App>,
    Extension(u): Extension<User>,
    Form(d): Form<Deposit>,
) -> Result {
    let uid = customer(&u)?;
    auth::limit(&app.db, &digest(&format!("checkout:{uid}")), 20).await?;
    if sqlx::query_scalar::<_, bool>("select verification from portal_ops")
        .fetch_one(&app.db)
        .await?
    {
        return Err(Error(503, "Pembayaran sementara tidak tersedia."));
    }
    let api = app
        .api
        .as_ref()
        .ok_or(Error(503, "Pembayaran belum tersedia"))?;
    let m = app
        .catalog
        .list(api, &app.db)
        .await
        .into_iter()
        .find(|m| m.code == d.method)
        .ok_or(Error(400, "Metode tidak tersedia"))?;
    if !m.accepts(d.amount) || d.date != checkout::today() {
        return Err(Error(
            400,
            "Periksa batas nominal atau muat ulang tanggal pengiriman.",
        ));
    }
    let id = checkout::reserve(
        &app.db,
        uid,
        &m,
        d.amount,
        &app.bearer,
        app.minutes,
        api.live(),
    )
    .await?;
    Ok(Redirect::to(&format!("/deposit/{id}")).into_response())
}
pub(super) async fn invoice(
    State(app): State<App>,
    Extension(u): Extension<User>,
    Path(id): Path<String>,
) -> Result<Markup> {
    let uid = customer(&u)?;
    let r=sqlx::query("select status,total,coalesce(payment,'{}') as payment,method,plan->>'price' as nominal,expires>now() as valid,to_char(expires at time zone 'Asia/Jakarta','DD Mon YYYY HH24:MI') as deadline,extract(epoch from expires)::bigint as until from invoices where uid=$1 and id::text=$2 and kind='topup' and gateway='fintar'").bind(uid).bind(&id).fetch_optional(&app.db).await?.ok_or(Error(404,"Deposit tidak ditemukan"))?;
    let status: &str = r.get("status");
    let payment: Value = r.get("payment");
    let pending = status == "PENDING" && r.get::<Option<bool>, _>("valid") == Some(true);
    let refresh = matches!(status, "PENDING" | "CREATING" | "UNKNOWN");
    Ok(page(
        "Pembayaran",
        html! {(menu())section.card.narrow #invoice aria-live="polite" hx-get=[refresh.then(||format!("/deposit/{id}"))] hx-trigger="every 8s" hx-select="#invoice" hx-swap="outerHTML"{
        small{"DEPOSIT"}h2{(if status=="PENDING"&&!pending{"Waktu pembayaran habis"}else{label(status)})}
        @if let Some(total)=r.get::<Option<i32>,_>("total"){
        @let amount=r.get::<String,_>("nominal").parse::<i32>().unwrap_or_default();
        p{"Nominal "(rupiah(amount))" · Biaya "(rupiah(total-amount))}h2{"Total "(rupiah(total))}}
        @if pending{
        p{"Batas waktu "(r.get::<String,_>("deadline"))" WIB"}strong data-until=(r.get::<i64,_>("until")){}
        @if let Some(qr)=payment["qr_string"].as_str(){
        @let code=qrcode::QrCode::new(qr).map_err(|_|Error(502,"QR tidak tersedia"))?;
        @let url=format!("data:image/svg+xml;base64,{}",base64::Engine::encode(&base64::engine::general_purpose::STANDARD,code.render::<qrcode::render::svg::Color>().min_dimensions(420,420).build()));
        img.qr src=(url) alt="QRIS untuk pembayaran";a.btn href=(url) download="deposit.svg"{"Unduh QR"}
        }@else if let Some(va)=payment["payment_code"].as_str(){
        p{(payment["display_name"].as_str().unwrap_or("Virtual Account"))}h2{code{(va)}}button data-copy=(va){"Salin"}
        p{"Konfirmasi transfer dapat memakan waktu beberapa jam."}
        }
        p{(payment["instructions"]["title"].as_str().unwrap_or(""))}
        @if let Some(steps)=payment["instructions"]["steps"].as_array(){ol{@for step in steps{li{(step.as_str().unwrap_or(""))}}}}
        }
        @if refresh{form method="post" action=(format!("/deposit/{id}")){button{"Periksa status"}}}
        @if !refresh{a href="/deposit"{"Buat pembayaran baru"}}
        }},
    ))
}

pub(super) async fn check(
    State(app): State<App>,
    Extension(u): Extension<User>,
    Path(id): Path<String>,
) -> Result {
    let uid = customer(&u)?;
    auth::limit(&app.db, &digest(&format!("check:{uid}")), 20).await?;
    let live = app
        .api
        .as_ref()
        .ok_or(Error(503, "Pembayaran belum tersedia."))?
        .live();
    let mut tx = app.db.begin().await?;
    let status=sqlx::query_scalar::<_,String>("select status from invoices where id::text=$1 and uid=$2 and kind='topup' and gateway='fintar' and livemode=$3 for update").bind(&id).bind(uid).bind(live).fetch_optional(&mut *tx).await?.ok_or(Error(404,"Invoice tidak ditemukan."))?;
    if status != "PAID" {
        sqlx::query("update invoices set payment_poll_attempt_at=null,payment_poll_verified_at=null where id::text=$1 and provider is not null and payment_poll_attempt_at<now()-interval '30 seconds'").bind(&id).execute(&mut *tx).await?;
        sqlx::query("update fintar_creates c set retry_at=now() from invoices i where c.invoice=i.id and i.id::text=$1 and i.status='UNKNOWN' and i.provider is null and c.last_error in ('network','rate_limited','upstream') and c.retry_at is null and c.attempts<10 and i.created>now()-interval '15 minutes'").bind(&id).execute(&mut *tx).await?;
    }
    tx.commit().await?;
    Ok(Redirect::to(&format!("/deposit/{id}")).into_response())
}
