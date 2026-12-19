create table cloud_inventory(
 account int references provider_accounts, region text, remote_id text,
 ip inet, hostname text, slug text, state text, tags text[], synced timestamptz default now(),
 claim_hash text unique, claim_until timestamptz, claim_ip inet, lease_end timestamptz, price int check(price>0),
 primary key(account,remote_id)
);
alter table vps_orders alter column plan drop not null, alter column image drop not null,
 add check(source='manual' or (plan is not null and image is not null));
alter table vps_instances add column recovery boolean;
create table cloud_actions(
 request uuid primary key, target uuid references vps_orders not null, actor text not null, kind text not null,
 status text not null default 'menunggu', created timestamptz default now(), result text, payload jsonb);
create index cloud_history on cloud_actions(target,created desc);
create unique index cloud_busy on cloud_actions(target) where status in ('menunggu','berjalan');
alter table jobs add column action_id uuid references cloud_actions;
