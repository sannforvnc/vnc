use super::*;

async fn prices(db: &PgPool, buy: bool) -> Result<Markup> {
    let plans = sqlx::query_as::<_, (i32, String, i32, i32, i32)>(
        "select id,name,price,days,slots from packages where active and not addon order by price",
    )
    .fetch_all(db)
    .await?;
    Ok(
        html! {div.grid.prices{@for (id,name,price,days,slots) in plans{article.card{small{(name)}h2{(rupiah(price))}p{(days)" hari · "(slots)" slot"}
        @if buy{form method="post"{input type="hidden" name="request" value=(random()?);input type="hidden" name="id" value=(id);input type="hidden" name="price" value=(price);button{"Beli dengan saldo"}}}
        @else{a href="/masuk"{"Pilih paket →"}}}}}},
    )
}
pub(super) async fn home(State(app): State<App>, user: Option<Extension<User>>) -> Result {
    let db = &app.db;
    let (headline,year,contact,announcement)=sqlx::query_as::<_,(String,i32,String,String)>("select headline,coalesce(founded_year,$1,extract(year from coalesce((select min(created) from users),now()) at time zone 'Asia/Jakarta')::int),contact,announcement from portal_content").bind(admin::default_year()).fetch_one(db).await?;
    if let Some(Extension(u)) = user {
        if u.admin {
            return Ok(Redirect::to("/admin").into_response());
        }
        let (name,balance,plan,end,slots,used)=sqlx::query_as::<_,(String,String,Option<String>,Option<String>,i64,i64)>("select u.name,balance::text,r.name,to_char(r.expires at time zone 'Asia/Jakarta','DD Mon YYYY HH24:MI'),coalesce(r.slots+(select coalesce(sum(slots),0) from subscription_sessions where uid=u.id and expires>now()),0)::bigint,(select count(*) from emulator_instances where uid=u.id and ended is null) from users u left join current_rental r on r.uid=u.id and r.expires>now() where u.id=$1").bind(u.id).fetch_one(db).await?;
        let notices = sqlx::query_scalar::<_, String>(
            "select message from notifications where uid=$1 order by created desc limit 6",
        )
        .bind(u.id)
        .fetch_all(db)
        .await?;
        return Ok(page("Beranda",html!{(menu())h1{"Halo, "(name)"!"}p{(announcement)}
 div.grid{article.card{small{"Saldo tersedia"}h2{(rupiah(balance))}a.btn href="/deposit"{"Deposit"}}
 article.card{small{"Paket aktif"}h2{(plan.unwrap_or("Belum ada".into()))}@if let Some(t)=end{p{"Hingga "(t)" WIB"}}a href="/paket"{"Pilih paket →"}}
 article.card{small{"Slot emulator"}h2{(used)" / "(slots)" terpakai"}a href="/sesi"{"Lihat sesi →"}}}
 h2{"Akses cepat"}div.grid{
 @for (path,title,desc) in [("/main/","Buka pemutar","Mulai game atau lanjutkan sesi."),("/vps","VPS saya","Lihat status aktivasi dan akses."),("/cloud","Akun cloud","Cek stok dan riwayat pembelian."),("/bantuan","Pusat bantuan","Kirim tiket atau baca balasan.")]{a.card.shortcut href=(path){strong{(title)" →"}span{(desc)}}}}
 h2{"Notifikasi"}@for n in notices{p.card{(n)}}}).into_response());
    }
    Ok(page("Sewa emulator Java",html!{
 section.hero{div{small{"EMULATOR J2ME ONLINE"}h1{(headline)}p{"Jalankan game dari browser, simpan progres, dan kembali bermain dari perangkat lain."}
 div.row{a.btn href="/daftar"{"Daftar →"}a href="/masuk"{"Masuk"}a href="#harga"{"Lihat harga ↓"}}}
 div.art aria-hidden="true"{div.orbit{}div.pad{span{"✚"}b{"● ●"}}}}
 @if !announcement.is_empty(){p.card{(announcement)}}
 section.steps{@for (n,title,text) in [("01","Pilih paket","Tentukan masa aktif dan slot."),("02","Isi saldo","Gunakan QRIS atau transfer bank."),("03","Mulai bermain","Pilih game dari koleksimu.")]{div{small{(n)}strong{(title)}p{(text)}}}}
 h2{"Layanan ZetaVNC"}div.grid{
 @for (title,text) in [("Emulator","Pilih game, perangkat, dan region. Lanjutkan sesi dari browser."),("Sewa VPS","Pesan dengan saldo dan gunakan kunci publik SSH milikmu."),("Akun cloud","Beli dari stok tersedia dan buka akses dengan sandi akun.")]{a.card.shortcut href="/masuk"{strong{(title)" →"}span{(text)}}}}
 h2 #harga{"Paket sewa"}(prices(db,false).await?)
 h2{"Pertanyaan umum"}details{summary{"Apakah harus memasang aplikasi?"}p{"Tidak. Buka portal dari browser untuk mengakses emulator."}}
 details{summary{"Apa itu slot?"}p{"Setiap slot dapat menjalankan satu sesi dalam waktu bersamaan."}}
 footer{"ZetaVNC · Sejak "(year)" · "(contact)" " a href="/status"{"Status layanan"}}
 }).into_response())
}
pub(super) async fn status(State(app): State<App>) -> Result<Markup> {
    sqlx::query("select 1").execute(&app.db).await?;
    Ok(page(
        "Status",
        html! {section.card{h1{"Status layanan"}p.good{"Portal dan database terhubung"}a href="/"{"Ke beranda"}}},
    ))
}
pub(super) async fn section(
    State(app): State<App>,
    Extension(u): Extension<User>,
    Path(path): Path<String>,
) -> Result<Markup> {
    let uid = customer(&u)?;
    let db = &app.db;
    let content = match path.as_str() {
        "paket" => {
            html! {h1{"Pilih paket sewa"}a href="/deposit"{"Isi saldo →"}p{"Pembelian berikutnya menambah durasi. Slot baru berlaku saat periode baru dimulai."}(prices(db,true).await?)}
        }
        "voucher" => {
            html! {h1{"Tukar voucher"}form.card method="post"{label{"Kode voucher" input required name="text" minlength="16" maxlength="64";}button{"Tukarkan"}}}
        }
        "bantuan" => {
            let contact: String = sqlx::query_scalar("select contact from portal_content")
                .fetch_one(db)
                .await?;
            let tickets=sqlx::query_as::<_,(String,Option<String>)>("select question,answer from support_tickets where uid=$1 order by created desc limit 50").bind(uid).fetch_all(db).await?;
            html! {h1{"Bantuan"}p{(contact)}form.card method="post"{label{"Ceritakan kendalamu" textarea required name="text" maxlength="1500"{}}button{"Kirim tiket"}}@for (q,a) in tickets{article.card{strong{(q)}p{(a.unwrap_or("Menunggu balasan".into()))}}}}
        }
        "akun" => {
            let devices=sqlx::query_as::<_,(String,String)>("select coalesce(device,'Perangkat'),to_char(expires at time zone 'Asia/Jakarta','DD Mon YYYY HH24:MI') from tokens where uid=$1 and expires>now() order by expires desc").bind(uid).fetch_all(db).await?;
            html! {h1{"Pengaturan akun"}
            form.card method="post" action="/akun/sandi"{
                h2{"Ganti kata sandi"}
                label{"Kata sandi lama" input type="password" autocomplete="current-password" name="current" required;}
                label{"Kata sandi baru" input type="password" autocomplete="new-password" name="password" minlength="12" maxlength="128" required;}
                p{"Setelah disimpan, semua perangkat harus masuk kembali."}
                button{"Simpan kata sandi"}
            }
            h2{"Perangkat aktif"}@for (d,e) in devices{article.card{(d)p{"Aktif sampai "(e)" WIB"}}}form method="post" action="/keluar"{button{"Keluar dari semua perangkat"}}}
        }
        "sesi" => {
            let rows=sqlx::query_as::<_,(String,String,bool)>("select coalesce(g.name,'Game'),coalesce(i.state,'–'),i.ended is null from emulator_instances i left join game_versions v on i.version=v.id left join games g on v.game=g.id where i.uid=$1 order by i.created desc limit 50").bind(uid).fetch_all(db).await?;
            html! {h1{"Riwayat sesi"}a.btn href="/main/"{"Buka pemutar"}@if rows.is_empty(){p.card{"Belum ada sesi. " a href="/game"{"Buka katalog"}}}@for (game,status,active) in rows{article.card{(game)" · "(if active{&status}else{"Selesai"})}}}
        }
        "game" => {
            let games=sqlx::query_as::<_,(i32,String,bool)>("select g.id,g.name,f.uid is not null from games g left join favorites f on f.game=g.id and f.uid=$1 where g.active and (g.owner is null or g.owner=$1) order by 3 desc,g.name").bind(uid).fetch_all(db).await?;
            html! {h1{"Katalog game"}a.btn href="/main/"{"Mulai bermain"}@if games.is_empty(){p.card{"Katalog masih kosong. Game yang ditambahkan akan muncul di sini."}}div.grid{@for (id,title,fav) in games{form.card method="post"{h2{(title)}button name="id" value=(id){(if fav{"Hapus dari favorit"}else{"Tambah favorit"})}}}}}
        }
        _ => return Err(Error(404, "Halaman tidak tersedia")),
    };
    Ok(page("Ruang pelanggan", html! {(menu())(content)}))
}
#[derive(Deserialize)]
pub(super) struct Action {
    id: Option<i32>,
    text: Option<String>,
    price: Option<i32>,
    request: Option<String>,
}
pub(super) async fn change(
    State(app): State<App>,
    Extension(u): Extension<User>,
    Path(path): Path<String>,
    Form(a): Form<Action>,
) -> Result {
    let uid = customer(&u)?;
    let mut tx = app.db.begin().await?;
    let text = a.text.as_deref().unwrap_or("").trim();
    sqlx::query("select id from users where id=$1 and not suspended for update")
        .bind(uid)
        .fetch_one(&mut *tx)
        .await?;
    match path.as_str() {
        "bantuan" if !text.is_empty() && text.chars().count() <= 1500 => {
            sqlx::query("insert into support_tickets(uid,question) values($1,$2)")
                .bind(uid)
                .bind(text)
                .execute(&mut *tx)
                .await?;
        }
        "game" => {
            if sqlx::query("delete from favorites where uid=$1 and game=$2")
                .bind(uid)
                .bind(a.id)
                .execute(&mut *tx)
                .await?
                .rows_affected()
                == 0
            {
                sqlx::query("insert into favorites(uid,game) select $1,id from games where id=$2 and active and (owner is null or owner=$1)").bind(uid).bind(a.id).execute(&mut *tx).await?;
            }
        }
        "paket" | "voucher" => {
            let sqlx::types::Json(plan): sqlx::types::Json<crate::settlement::Plan> = if path
                == "voucher"
            {
                sqlx::query_scalar("update rental_vouchers set redeemed_by=$1,redeemed_at=now() where digest=$2 and redeemed_by is null and expires>now() returning plan").bind(uid).bind(digest(text)).fetch_optional(&mut *tx).await?.ok_or(Error(409,"Voucher tidak berlaku"))?
            } else {
                let key = a
                    .request
                    .filter(|s| s.len() == 64 && s.bytes().all(|c| c.is_ascii_hexdigit()))
                    .ok_or(Error(400, "Ulangi pemilihan paket"))?;
                let plan:sqlx::types::Json<crate::settlement::Plan>=sqlx::query_scalar("select to_jsonb(p) from packages p where id=$1 and active and not addon and price=$2 for share").bind(a.id).bind(a.price).fetch_optional(&mut *tx).await?.ok_or(Error(409,"Harga berubah. Pilih ulang paket."))?;
                let op = &digest(&format!("{uid}:{key}"))[..32];
                if sqlx::query_scalar::<_, bool>(
                    "select exists(select 1 from wallet_entries where id=$1::text::uuid)",
                )
                .bind(op)
                .fetch_one(&mut *tx)
                .await?
                {
                    return Ok(Redirect::to("/").into_response());
                }
                if sqlx::query("with debited as(update users set balance=balance-$1::int where id=$2 and balance>=$1::int returning balance) insert into wallet_entries(id,uid,kind,amount,balance_after,pid,note) select $3::text::uuid,$2,'purchase',-$1::int,balance,$4,'Beli paket' from debited").bind(plan.price).bind(uid).bind(op).bind(a.id).execute(&mut *tx).await?.rows_affected()!=1{return Err(Error(409,"Saldo belum cukup. Isi saldo melalui Deposit."))}
                plan
            };
            crate::settlement::grant(&mut tx, uid, &plan, chrono::Utc::now())
                .await
                .map_err(|_| Error(409, "Aktivasi gagal. Saldo tidak dipotong."))?;
            tx.commit().await?;
            return Ok(Redirect::to("/").into_response());
        }
        _ => return Err(Error(400, "Permintaan tidak sesuai")),
    }
    tx.commit().await?;
    Ok(Redirect::to(&format!("/{path}")).into_response())
}

pub(super) async fn policy(State(app): State<App>) -> Result<Markup> {
    let contact = sqlx::query_scalar::<_, String>("select contact from portal_content")
        .fetch_one(&app.db)
        .await?;
    Ok(page(
        "Kebijakan",
        html! {section.card{h1{"Syarat layanan"}p{"Gunakan layanan sesuai hukum dan ketentuan penyedia. Gunakan hanya game yang berhak Anda jalankan. Sewa berakhir sesuai durasi paket. Simpan data sebelum masa aktif berakhir."}h2{"Kebijakan refund"}p{"Pembayaran VA dan QRIS tidak otomatis dikembalikan. Untuk pembayaran ganda atau layanan yang gagal aktif, kirim ID transaksi melalui Bantuan agar kami dapat memeriksanya."}h2{"Kontak"}p{(if contact.trim().is_empty(){"admin@zeetasi.cloud"}else{&contact})}a href="/bantuan"{"Buat tiket"}}},
    ))
}
