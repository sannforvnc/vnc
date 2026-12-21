use super::*;

pub(super) async fn list(State(app): State<App>, Extension(u): Extension<User>) -> Result<Markup> {
    admin::only(&u)?;
    let plans = sqlx::query_as::<_, (i32, String, i32, i32, i32, bool)>(
        "select id,name,days,slots,price,active from packages where not addon order by id",
    )
    .fetch_all(&app.db)
    .await?;
    Ok(page(
        "Paket dan voucher",
        html! {
            a href="/admin"{"← Ringkasan"}
            h1{"Paket dan voucher"}
            form.card method="post" {
                input type="hidden" name="nonce" value=(random()?);
                h2{"Tambah paket"}
                label{"Nama" input required name="name" maxlength="70";}
                label{"Durasi (hari)" input required type="number" name="days" min="1" max="3650";}
                label{"Slot" input required type="number" name="slots" min="1" max="100";}
                label{"Harga (Rp)" input required type="number" name="price" min="1" max="10000000";}
                button name="action" value="add"{"Terbitkan paket"}
            }
            div.grid{@for (id,name,days,slots,price,active) in plans{
                article.card{
                    h2{(name)}
                    p{(days)" hari · "(slots)" slot · "(rupiah(price))}
                    form method="post"{
                        input type="hidden" name="nonce" value=(random()?);
                        input type="hidden" name="id" value=(id);
                        label{"Harga baru" input type="number" required name="price" min="1" max="10000000" value=(price);}
                        button name="action" value="price"{"Simpan harga"}
                    }
                    form method="post"{
                        input type="hidden" name="nonce" value=(random()?);
                        input type="hidden" name="id" value=(id);
                        @if active {button name="action" value="hide"{"Hentikan penjualan"}}
                        @else {button name="action" value="show"{"Jual kembali"}}
                    }
                    @if active {
                        details{summary{"Buat voucher"}
                        form method="post"{
                        input type="hidden" name="nonce" value=(random()?);
                            input type="hidden" name="id" value=(id);
                            label{"Jumlah kode" input required type="number" name="count" min="1" max="50" value="1";}
                            p{"Setiap kode memberikan satu paket gratis. Berlaku tujuh hari."}
                            button name="action" value="issue"{"Terbitkan kode"}
                        }}
                    }
                }
            }}
        },
    ))
}

#[derive(Deserialize)]
pub(super) struct Edit {
    action: String,
    id: Option<i32>,
    nonce: String,
    name: Option<String>,
    days: Option<i32>,
    slots: Option<i32>,
    price: Option<i32>,
    count: Option<i32>,
}
const BAD: Error = Error(400, "Periksa isian paket dan jumlah voucher.");
pub(super) async fn change(
    State(app): State<App>,
    Extension(u): Extension<User>,
    Form(c): Form<Edit>,
) -> Result {
    admin::only(&u)?;
    let mut tx = app.db.begin().await?;
    if c.nonce.len() != 64 || !c.nonce.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(BAD);
    }
    if sqlx::query("insert into plan_requests(nonce,aid) values($1,$2) on conflict do nothing")
        .bind(c.nonce)
        .bind(u.id)
        .execute(&mut *tx)
        .await?
        .rows_affected()
        == 0
    {
        return Err(Error(
            409,
            "Permintaan sudah diproses. Muat ulang daftar paket.",
        ));
    }
    let mut codes = Vec::new();
    let price = c.price.filter(|x| (1..=10_000_000).contains(x));
    let id: i32 = match c.action.as_str() {
        "add" => {
            let name = c.name.as_deref().unwrap_or_default().trim();
            if name.is_empty() || name.chars().count() > 70 {
                return Err(BAD);
            }
            sqlx::query_scalar(
                "insert into packages(name,days,slots,price) values($1,$2,$3,$4) returning id",
            )
            .bind(name)
            .bind(c.days.filter(|x| (1..=3650).contains(x)).ok_or(BAD)?)
            .bind(c.slots.filter(|x| (1..=100).contains(x)).ok_or(BAD)?)
            .bind(price.ok_or(BAD)?)
            .fetch_one(&mut *tx)
            .await?
        }
        "price" => sqlx::query_scalar(
            "update packages set price=$1 where id=$2 and not addon returning id",
        )
        .bind(price.ok_or(BAD)?)
        .bind(c.id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(BAD)?,
        "show" | "hide" => sqlx::query_scalar(
            "update packages set active=$1 where id=$2 and not addon returning id",
        )
        .bind(c.action == "show")
        .bind(c.id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(BAD)?,
        "issue" => {
            let id = c.id.ok_or(BAD)?;
            let plan: serde_json::Value = sqlx::query_scalar(
                "select to_jsonb(p) from packages p where id=$1 and active and not addon for share",
            )
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?
            .ok_or(BAD)?;
            for _ in 0..c.count.filter(|x| (1..=50).contains(x)).ok_or(BAD)? {
                let code = random()?[..32].to_owned();
                sqlx::query("insert into rental_vouchers(digest,plan,aid) values($1,$2,$3)")
                    .bind(digest(&code))
                    .bind(&plan)
                    .bind(u.id)
                    .execute(&mut *tx)
                    .await?;
                codes.push(code);
            }
            id
        }
        _ => return Err(BAD),
    };
    sqlx::query("insert into audit_logs(aid,action) values($1,$2)")
        .bind(u.id)
        .bind(format!(
            "paket #{id} {} · {} voucher",
            c.action,
            codes.len()
        ))
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    if codes.is_empty() {
        return Ok(Redirect::to("/admin/paket").into_response());
    }
    Ok(page(
        "Voucher",
        html! {
            h1{"Voucher diterbitkan"}p{"Simpan sekarang. Kode hanya ditampilkan sekali."}
            @for code in codes{p.card{code{(code)}}}
            a href="/admin/paket"{"Kembali ke daftar paket"}
        },
    )
    .into_response())
}
