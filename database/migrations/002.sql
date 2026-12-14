alter table emulator_instances add column recover boolean not null default false, add column restart_minutes int check(restart_minutes between 10 and 10080), add column started timestamptz default now(), add column retries int not null default 0;
create table resource_usage(instance uuid references emulator_instances, sampled timestamptz default now(),cpu text,ram text,primary key(instance,sampled));
create table system_settings(name text primary key,value jsonb not null);
create table permissions(name text primary key);
insert into permissions values('games'),('support');
create table vnc_connections(id serial primary key,instance uuid references emulator_instances,connected timestamptz default now(),disconnected timestamptz);
create index on notifications(uid,created);
create index on subscription_sessions(uid,expires);
