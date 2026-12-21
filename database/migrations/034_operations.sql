create table portal_ops(
 id int primary key check(id=1), cap bigint not null default 0 check(cap>=0),
 verification boolean not null default false, warnings text not null default ''
);
insert into portal_ops(id) values(1);
create table provision_budget(
 target uuid primary key references vps_orders, day date not null, cents integer not null check(cents>0)
);
create table portal_alerts(
 kind text primary key, pending boolean not null default true, last_sent timestamptz
);
