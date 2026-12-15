create table provider_accounts(
 id serial primary key, provider text not null, label text unique not null, secret jsonb not null, mask text not null,
 status text not null default 'disabled', weight int not null default 1, max_instances int not null, budget numeric(14,4) not null,
 regions text[] not null, quota jsonb, synced timestamptz);
create table vps_plans(id serial primary key,name text unique not null,ram_mb int not null,vcpu int not null,disk_gb int,price int not null check(price>0),unit text check(unit in ('day','week','month')),active boolean not null default false);
insert into vps_plans(name,ram_mb,vcpu,price) select gb||' GB · '||cpu||' vCPU',gb*1024,cpu,price from (values (1,1,5000),(2,1,6000),(4,2,7000),(8,4,8000),(16,4,10000),(32,8,15000)) p(gb,cpu,price);
create table vps_sizes(account int references provider_accounts,slug text,ram_mb int not null,vcpu int not null,disk_gb int not null,available boolean not null,primary key(account,slug));
create table vps_plan_provider_map(plan int references vps_plans,account int,slug text,cost numeric(14,6) not null check(cost>0),period text not null check(period in ('hour','month')),override_reason text,primary key(plan,account),foreign key(account,slug) references vps_sizes);
create table vps_regions(account int references provider_accounts,code text,name text not null,country text,network text,available boolean not null,visible boolean not null default false,position int default 0,primary key(account,code));
create table vps_images(account int,region text,image text,name text not null,available boolean not null,visible boolean not null default false,position int default 0,primary key(account,region,image),foreign key(account,region) references vps_regions);
create table fx_rates(id serial primary key,rate numeric(12,3) not null check(rate>0),source text not null,created timestamptz default now());
create table vps_policy(id int primary key check(id=1),paused boolean default true,margin int default 20,budget numeric(14,4) default 0,hourly int default 3,per_user int default 3,review boolean default true,grants int default 2);
insert into vps_policy(id) values(1);
alter table users add column vps_verified boolean not null default false;
create table vps_orders(id uuid primary key,uid int not null references users,plan int not null references vps_plans,account int not null references provider_accounts,region text not null,image text not null,slug text not null,source text not null,aid int references admins,reason text,status text not null,price int not null,cost numeric(14,6) not null,days int,login_key text,invoice uuid unique references invoices,created timestamptz not null default now(),terms_at timestamptz,foreign key(account,region,image) references vps_images);
create index vps_owner on vps_orders(uid,created desc);
create table vps_instances(id uuid primary key references vps_orders,provider_account int references provider_accounts,remote_id text,region text,ip inet,username text,password jsonb,revealed timestamptz,ssh_key_id text,firewall_id text,tag text unique not null,ready timestamptz,expires timestamptz,status text not null,submitted timestamptz,unique(provider_account,remote_id));
create table jobs(id bigserial primary key,kind text not null,target text not null,attempts int default 0,due timestamptz not null default now(),created timestamptz default now(),unique(kind,target));
create index jobs_due on jobs(due);
create table vps_events(id bigserial primary key,order_id uuid references vps_orders,event text not null,created timestamptz default now());
create table vps_abuse_reports(id bigserial primary key,order_id uuid references vps_orders,report text not null,status text default 'open',created timestamptz default now());
create table vps_orphans(account int references provider_accounts,region text,remote_id text,tag text,seen timestamptz default now(),primary key(account,region,remote_id));
alter table invoices drop constraint invoices_kind_check,add check(kind in ('package','topup','vps'));
alter table wallet_entries drop constraint wallet_entries_check,add column vps_order uuid references vps_orders,
 add check ((kind='topup' and amount>0 and invoice is not null and pid is null and aid is null and vps_order is null)
 or (kind='purchase' and amount<0 and invoice is null and pid is not null and aid is null and vps_order is null)
 or (kind='credit' and amount>0 and invoice is null and pid is null and aid is not null and vps_order is null)
 or (vps_order is not null and invoice is null and pid is null and aid is null and ((kind in ('vps','renew') and amount<0) or (kind='refund' and amount>0))));
create unique index vps_once on wallet_entries(vps_order,kind) where kind in ('vps','refund');
