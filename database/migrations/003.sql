create table control_presets(id serial primary key,name text unique not null,config jsonb not null,is_default boolean default false);
create unique index one_default on control_presets(is_default) where is_default;
create table backup_jobs(id serial primary key,created timestamptz default now(),status text,bytes bigint);
