use super::*;
use base64::{Engine, engine::general_purpose::STANDARD};
use ring::aead::{AES_256_GCM, Aad, LessSafeKey, Nonce, UnboundKey};
use serde_json::{Value, json};
const LOCKED: Error = Error(503, "Akses stok belum tersedia.");
fn key_id() -> String {
    env::var("VPS_KEY_ID").unwrap_or_else(|_| "v1".into())
}
fn key(id: &str) -> Result<LessSafeKey> {
    let raw = if id == key_id() {
        env::var("VPS_SECRET_KEY").map_err(|_| LOCKED)?
    } else {
        serde_json::from_str::<Value>(&env::var("VPS_PREVIOUS_KEYS").map_err(|_| LOCKED)?)
            .map_err(|_| LOCKED)?[id]
            .as_str()
            .ok_or(LOCKED)?
            .to_owned()
    };
    Ok(LessSafeKey::new(
        UnboundKey::new(&AES_256_GCM, &STANDARD.decode(raw).map_err(|_| LOCKED)?)
            .map_err(|_| LOCKED)?,
    ))
}
fn seal(stock: &str, data: Value) -> Result<Value> {
    use ring::rand::{SecureRandom, SystemRandom};
    let mut iv = [0; 12];
    SystemRandom::new().fill(&mut iv).map_err(|_| LOCKED)?;
    let mut bytes = data.to_string().into_bytes();
    let id = key_id();
    let tag = key(&id)?
        .seal_in_place_separate_tag(
            Nonce::assume_unique_for_key(iv),
            Aad::from(format!("account-stock:{stock}")),
            &mut bytes,
        )
        .map_err(|_| LOCKED)?;
    Ok(
        json!({"id":id,"iv":STANDARD.encode(iv),"tag":STANDARD.encode(tag),"data":STANDARD.encode(bytes)}),
    )
}
fn open(stock: &str, data: Value) -> Result<Value> {
    let decode = |field: &str| {
        STANDARD
            .decode(data[field].as_str().unwrap_or_default())
            .map_err(|_| LOCKED)
    };
    let mut bytes = decode("data")?;
    let tag = decode("tag")?;
    if tag.len() != 16 {
        return Err(LOCKED);
    }
    bytes.extend(tag);
    let plain = key(data["id"].as_str().ok_or(LOCKED)?)?
        .open_in_place(
            Nonce::try_assume_unique_for_key(&decode("iv")?).map_err(|_| LOCKED)?,
            Aad::from(format!("account-stock:{stock}")),
            &mut bytes,
        )
        .map_err(|_| LOCKED)?;
    serde_json::from_slice(plain).map_err(|_| LOCKED)
}
async fn reauth(app: &App, u: &User, password: String) -> Result<()> {
    use argon2::{Argon2, PasswordHash, PasswordVerifier};
    auth::limit(&app.db, &digest(&format!("stock:{}:{}", u.admin, u.id)), 10).await?;
    let hash = sqlx::query_scalar::<_, String>(if u.admin {
        "select hash from admins where id=$1"
    } else {
        "select hash from users where id=$1 and not suspended"
    })
    .bind(u.id)
    .fetch_one(&app.db)
    .await?;
    if !tokio::task::spawn_blocking(move || {
        PasswordHash::new(&hash).is_ok_and(|h| {
            Argon2::default()
                .verify_password(password.as_bytes(), &h)
                .is_ok()
        })
    })
    .await
    .unwrap_or(false)
    {
        return Err(Error(403, "Periksa sandi."));
    }
    Ok(())
}
pub(super) async fn list(State(app): State<App>, Extension(u): Extension<User>) -> Result<Markup> {
    let uid = customer(&u)?;
    let stock=sqlx::query_as::<_,(i32,String,i32,String)>("select id,name,price,gen_random_uuid()::text from account_products p where active and price is not null and exists(select 1 from account_stock where product=p.id and order_id is null) order by price").fetch_all(&app.db).await?;
    let orders=sqlx::query_as::<_,(String,String,String)>("select o.id::text,p.name,o.status from account_orders o join account_products p on p.id=o.product where o.uid=$1 order by o.created desc").bind(uid).fetch_all(&app.db).await?;
    Ok(page(
        "Akun cloud",
        html! {(menu())h1{"Akun cloud"}
        @if stock.is_empty(){p.card{"Stok habis."}}
        div.grid{@for (product,name,price,id) in stock{form.card method="post"{h2{(name)}p{(rupiah(price))}
        input type="hidden" name="id" value=(id);input type="hidden" name="product" value=(product);input type="hidden" name="price" value=(price);
        label{input required type="checkbox" name="terms";" Setuju dengan ketentuan penyedia dan harga akun."}button{"Beli dengan saldo"}}}}
        h2{"Riwayat"}@for (id,name,status) in orders{article.card{strong{(name)}p{(status)}@if status=="delivered"{form method="post" action="/cloud/akses"{input type="hidden" name="id" value=(id);label{"Sandi ZetaVNC" input required type="password" name="password";}button{"Lihat akses"}}}}}
        },
    ))
}
#[derive(Deserialize)]
pub(super) struct Reveal {
    id: String,
    password: String,
}
pub(super) async fn reveal(
    State(app): State<App>,
    Extension(u): Extension<User>,
    Form(f): Form<Reveal>,
) -> Result<Markup> {
    let uid = customer(&u)?;
    reauth(&app, &u, f.password).await?;
    let (id,data)=sqlx::query_as::<_,(String,Value)>("select s.id::text,s.secret from account_stock s join account_orders o on s.order_id=o.id where o.id::text=$1 and o.uid=$2 and o.status='delivered'").bind(f.id).bind(uid).fetch_optional(&app.db).await?.ok_or(Error(404,"Akun tidak ditemukan."))?;
    let data = open(&id, data)?;
    Ok(page(
        "Akses akun",
        html! {(menu())section.card{h1{"Akses akun"}@for field in ["login","secret","instructions"]{p{code{(data[field].as_str().unwrap_or_default())}}}}},
    ))
}
#[derive(Deserialize)]
pub(super) struct Order {
    id: String,
    product: i32,
    price: i32,
    terms: String,
}
pub(super) async fn buy(
    State(app): State<App>,
    Extension(u): Extension<User>,
    Form(f): Form<Order>,
) -> Result {
    let uid = customer(&u)?;
    if f.terms != "on" {
        return Err(Error(400, "Setujui ketentuan."));
    }
    let mut tx = app.db.begin().await?;
    if sqlx::query("insert into account_orders(id,uid,product,price,payment,status,terms_accepted,delivered_at) select $1::text::uuid,$2,id,price,'wallet','delivered',now(),now() from account_products where id=$3 and active and price=$4 on conflict do nothing").bind(&f.id).bind(uid).bind(f.product).bind(f.price).execute(&mut *tx).await?.rows_affected()!=1{return Err(Error(409,"Periksa harga dan riwayat."))}
    let (id,data)=sqlx::query_as::<_,(String,Value)>("update account_stock set order_id=$1::text::uuid where id=(select id from account_stock where product=$2 and order_id is null order by created,id limit 1 for update skip locked) returning id::text,secret").bind(&f.id).bind(f.product).fetch_optional(&mut *tx).await?.ok_or(Error(409,"Stok habis."))?;
    open(&id, data)?;
    if sqlx::query("with charged as (update users set balance=balance-$2::int where id=$1 and not suspended and balance>=$2::int returning balance) insert into wallet_entries(id,uid,kind,amount,balance_after,account_order,note) select gen_random_uuid(),$1,'account_purchase',-$2::int,balance,$3::text::uuid,'Akun cloud' from charged").bind(uid).bind(f.price).bind(f.id).execute(&mut *tx).await?.rows_affected()!=1{return Err(Error(409,"Periksa saldo."))}
    tx.commit().await?;
    Ok(Redirect::to("/cloud").into_response())
}
pub(super) async fn panel(State(app): State<App>, Extension(u): Extension<User>) -> Result<Markup> {
    admin::only(&u)?;
    let items=sqlx::query_as::<_,(i32,String,i64)>("select p.id,p.name,count(s.id) from account_products p left join account_stock s on s.product=p.id and s.order_id is null group by p.id order by p.id").fetch_all(&app.db).await?;
    Ok(page(
        "Stok cloud",
        html! {a href="/admin"{"Admin"}h1{"Stok akun cloud"}
        form.card method="post"{label{"Produk" select name="product"{@for (id,name,n) in items{option value=(id){(name)" · "(n)" tersisa"}}}}
        label{"Login" input required name="login" maxlength="200";}label{"Sandi akun cloud" input required name="secret" type="password" maxlength="4000" autocomplete="new-password";}
        label{"Petunjuk" textarea name="instructions" maxlength="1000"{}}
        label{"Konfirmasi sandi admin" input type="password" name="password" required;}button{"Tambah stok"}}},
    ))
}
#[derive(Deserialize)]
pub(super) struct Stock {
    product: i32,
    login: String,
    secret: String,
    instructions: String,
    password: String,
}
pub(super) async fn change(
    State(app): State<App>,
    Extension(u): Extension<User>,
    Form(f): Form<Stock>,
) -> Result {
    admin::only(&u)?;
    if f.login.trim().is_empty()
        || f.secret.is_empty()
        || f.login.len() > 200
        || f.secret.len() > 4000
        || f.instructions.len() > 1000
    {
        return Err(Error(400, "Periksa data stok."));
    }
    reauth(&app, &u, f.password).await?;
    let id = sqlx::query_scalar::<_, String>("select gen_random_uuid()::text")
        .fetch_one(&app.db)
        .await?;
    let data = seal(
        &id,
        json!({"login":f.login,"secret":f.secret,"instructions":f.instructions}),
    )?;
    sqlx::query("with added as (insert into account_stock(id,product,secret) values($1::text::uuid,$2,$3) returning id) insert into audit_logs(aid,action) select $4,'Stok cloud '||id from added").bind(id).bind(f.product).bind(data).bind(u.id).execute(&app.db).await?;
    Ok(Redirect::to("/admin/cloud").into_response())
}
