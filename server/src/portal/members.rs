use super::*;
use axum::extract::Query;

#[derive(Deserialize)]
pub(super) struct Search {
    q: Option<String>,
}

pub(super) async fn list(
    State(app): State<App>,
    Extension(u): Extension<User>,
    Query(search): Query<Search>,
) -> Result<Markup> {
    admin::only(&u)?;
    let q = search.q.unwrap_or_default();
    let rows=sqlx::query("select u.id,u.name,u.email,u.suspended,u.balance::text as balance,r.name as plan,r.slots,to_char(r.expires at time zone 'Asia/Jakarta','DD Mon YYYY HH24:MI') as expiry,gen_random_uuid()::text as request
        from users u left join current_rental r on u.id=r.uid and r.expires>now()
        where strpos(lower(u.name),lower($1))>0 or strpos(lower(u.email),lower($1))>0 or u.id::text=$1
        order by u.id desc limit 50").bind(q.trim()).fetch_all(&app.db).await?;
    Ok(page(
        "Pelanggan",
        html! {
            a href="/admin"{"← Ringkasan"}
            h1{"Pelanggan"}
            form.card method="get"{label{"Nama, email, atau ID" input name="q" value=(q) maxlength="120";}button{"Cari"}}
            @if rows.is_empty(){p.card{"Pelanggan tidak ditemukan."}}
            @for r in rows{
                @let id=r.get::<i32,_>("id");
                @let suspended=r.get::<bool,_>("suspended");
                article.card{
                    h2{(r.get::<String,_>("name"))" · #"(id)}
                    p{(r.get::<String,_>("email"))" · "(if suspended{"Ditangguhkan"}else{"Aktif"})}
                    p{"Saldo "(rupiah(r.get::<String,_>("balance")))}
                    @if let Some(plan)=r.get::<Option<String>,_>("plan"){
                        p{(plan)" · "(r.get::<i32,_>("slots"))" slot hingga "(r.get::<String,_>("expiry"))" WIB"}
                    }
                    details{summary{"Kelola akun"}
                        form method="post"{
                            input type="hidden" name="id" value=(id);
                            input type="hidden" name="request" value=(r.get::<String,_>("request"));
                            label{"Alasan" input required name="reason" maxlength="200";}
                            label{"Nominal untuk koreksi saldo" input type="number" name="amount" min="1" max="10000000";}
                            label{input required type="checkbox";" Saya sudah memeriksa akun dan tindakan ini."}
                            div.row{button name="action" value="credit"{"Tambah saldo"}
                            button name="action" value="debit"{"Kurangi saldo"}
                            @if suspended{button name="action" value="resume"{"Aktifkan kembali"}}
                            @else{button name="action" value="suspend"{"Tangguhkan dan keluarkan"}}}
                        }
                    }
                }
            }
        },
    ))
}

#[derive(Deserialize)]
pub(super) struct Change {
    id: i32,
    request: String,
    action: String,
    amount: Option<String>,
    reason: String,
}
pub(super) async fn change(
    State(app): State<App>,
    Extension(u): Extension<User>,
    Form(c): Form<Change>,
) -> Result {
    admin::only(&u)?;
    let reason = c.reason.trim();
    if reason.is_empty() || reason.chars().count() > 200 || reason.chars().any(char::is_control) {
        return Err(Error(400, "Alasan wajib diisi, maksimal 200 karakter."));
    }
    let mut tx = app.db.begin().await?;
    let mut audit = format!("{} #{}", c.action, c.id);
    match c.action.as_str() {
        "suspend" | "resume" => {
            let suspended = c.action == "suspend";
            if sqlx::query(
                "update users set suspended=$1 where id=$2 and suspended is distinct from $1",
            )
            .bind(suspended)
            .bind(c.id)
            .execute(&mut *tx)
            .await?
            .rows_affected()
                == 0
            {
                return Err(Error(
                    409,
                    "Akun tidak ditemukan atau status sudah berubah.",
                ));
            }
            if suspended {
                sqlx::query("delete from tokens where uid=$1")
                    .bind(c.id)
                    .execute(&mut *tx)
                    .await?;
            }
        }
        "credit" | "debit" => {
            let amount = c
                .amount
                .as_deref()
                .and_then(|v| v.parse::<i32>().ok())
                .filter(|a| (1..=10_000_000).contains(a))
                .ok_or(Error(400, "Isi nominal Rp1 sampai Rp10.000.000."))?;
            let delta = if c.action == "credit" {
                amount
            } else {
                -amount
            };
            let request = c.request;
            if request.len() != 36
                || !request.bytes().enumerate().all(|(i, b)| {
                    if matches!(i, 8 | 13 | 18 | 23) {
                        b == b'-'
                    } else {
                        b.is_ascii_hexdigit()
                    }
                })
            {
                return Err(Error(400, "Muat ulang halaman pelanggan."));
            }
            let entry=sqlx::query("with changed as (
                update users set balance=balance+$1::int where id=$2 and balance+$1::int>=0 returning id,balance
            ) insert into wallet_entries(id,uid,kind,amount,balance_after,aid,note)
            select $3::text::uuid,id,$4,$1::int,balance,$5,$6 from changed on conflict(id) do nothing")
            .bind(delta).bind(c.id).bind(&request).bind(&c.action).bind(u.id).bind(reason).execute(&mut *tx).await?;
            if entry.rows_affected() != 1 {
                tx.rollback().await?;
                return Err(Error(
                    409,
                    "Saldo tidak cukup, akun tidak tersedia, atau transaksi telah diproses.",
                ));
            }
            audit.push_str(&format!(" {delta} {request}"));
        }
        _ => return Err(Error(400, "Aksi tidak tersedia")),
    }
    sqlx::query("insert into audit_logs(aid,action) values($1,$2)")
        .bind(u.id)
        .bind(format!("{audit}: {reason}"))
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(Redirect::to(&format!("/admin/pelanggan?q={}", c.id)).into_response())
}
