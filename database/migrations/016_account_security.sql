create table factors(owner text primary key,secret jsonb not null,enabled boolean default false,created timestamptz default now(),last_step bigint default 0,recovery text[] default '{}');
create table reset_codes(owner text primary key,digest text not null,expires timestamptz not null);
