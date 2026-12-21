use super::*;

fn layout(bridge: bool, body: Markup) -> Response {
    html! {(DOCTYPE)html lang="id"{head{
        meta charset="utf-8";meta name="viewport" content="width=device-width, initial-scale=1";
        title{"Emulator · ZetaVNC"}
        link rel="stylesheet" href="/main/static/player.css";
        script type="module" src="/main/static/player.js"{}
    }body data-bridge=(bridge){
        main{nav{a href="/"{"ZetaVNC"}a href=(if bridge{"/emulators"}else{"/sesi"}){"Semua sesi ↗"}}
        (body) p #status role="status"{}}
    }}}
    .into_response()
}

pub(super) async fn index(State(app): State<App>, Extension(user): Extension<User>) -> Result {
    let uid = customer(&user)?;
    let runs=sqlx::query_as::<_,(String,String,String)>("select i.id::text,g.name,i.state from emulator_instances i join game_versions v on v.id=i.version join games g on g.id=v.game where i.uid=$1 and ended is null order by i.created desc").bind(uid).fetch_all(&app.db).await?;
    let games=sqlx::query_as::<_,(i32,String,bool)>("select g.id,g.name,needs_network from games g join game_files f on f.version=g.current_id where active and (owner=$1 or owner is null) order by name").bind(uid).fetch_all(&app.db).await?;
    let stopped = if app.bridge {
        Vec::new()
    } else {
        sqlx::query_as::<_, (String, String)>("select i.id::text,g.name from emulator_instances i join game_versions v on v.id=i.version join games g on g.id=v.game join game_files f on f.version=v.id where i.uid=$1 and i.ended is not null and i.created_by_admin is null and g.active and (g.owner is null or g.owner=$1) and not g.needs_network order by i.ended desc limit 30").bind(uid).fetch_all(&app.db).await?
    };
    let regions = sqlx::query_as::<_, (String, String)>(
        "select id::text,name from emulator_regions where not draining order by name",
    )
    .fetch_all(&app.db)
    .await?;
    let profiles = sqlx::query_scalar::<_, String>(
        "select name from emulator_profiles order by width desc,height desc,name",
    )
    .fetch_all(&app.db)
    .await?;
    Ok(layout(
        app.bridge,
        html! {
            h1{"Emulator"}p{"Tutup halaman untuk meninggalkan game tetap berjalan. Hentikan sesi untuk mengembalikan slot."}
            @for (id,name,state) in &runs{section{strong{(name)}@if state=="Online"{a.btn href=(format!("/main/{id}")){"Lanjutkan"}}@else{"Menyiapkan sesi…"}}}
            @if !stopped.is_empty(){h2{"Sesi yang dihentikan"}
                @for (id,name) in &stopped{section{strong{(name)}button type="button" data-restart=(id){"Mulai lagi"}}}
            }
            @if games.is_empty(){section{"Katalog masih kosong. " @if app.bridge{a href="/emulators#buat-sesi"{"Tambah game"}}}}
            @else{form #launch{h2{"Sesi baru"}
                label{"Game" select name="game" required{@for (id,name,online) in games{option value=(id) disabled[online && !app.bridge]{(name)@if online && !app.bridge{" · perlu jaringan"}}}}}
                label{"Perangkat" select name="profile" required{@for name in profiles{option{(name)}}}}
                @if app.bridge{label{"Region" select name="region"{option value=""{"Utama"}}}}@else{fieldset{legend{"Region"}label{input type="radio" name="region" value="" checked;"Utama · lokal"}@for (id,name) in regions{@if crate::slots::configured(&id){label{input type="radio" name="region" value=(id);(name)}}}}}
                button{"Mulai bermain"}
            }}
        },
    ))
}

pub(super) async fn screen(
    State(app): State<App>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
) -> Result {
    let name=sqlx::query_scalar::<_,String>("select g.name from emulator_instances i join game_versions v on i.version=v.id join games g on g.id=v.game where i.uid=$1 and i.id::text=$2 and ended is null and state='Online'").bind(customer(&user)?).bind(&id).fetch_optional(&app.db).await?.ok_or(Error(404,"Sesi tidak tersedia."))?;
    Ok(layout(
        app.bridge,
        html! {
            section{strong{(name)}a href="/main/"{"Kembali"}}
            div #screen data-id=(id){}
            div.pad{@for (key,label) in [(65470,"F1"),(65362,"↑"),(65471,"F2"),(65361,"←"),(65293,"OK"),(65363,"→"),(42,"*"),(65364,"↓"),(35,"#")]{button data-key=(key){(label)}}}
            details{summary{"Tombol angka"}div.pad{@for n in 0..10{button data-key=(48+n){(n)}}}}
            section{button #retry{"Sambung ulang"}button #stop{"Hentikan sesi"}}
            dialog{h2{"Hentikan sesi?"}p{"Progres yang belum disimpan bisa hilang."}form method="dialog"{button{"Batal"}button #confirm type="button"{"Ya, hentikan"}}}
        },
    ))
}
