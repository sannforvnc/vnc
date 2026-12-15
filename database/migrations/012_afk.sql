alter table packages add column afk_slots int not null default 1 check(afk_slots between 0 and 100);
alter table subscriptions add column afk_slots int not null default 1;
alter table emulator_instances add column afk jsonb not null default '{"mode":"normal"}', add column activity jsonb not null default '{}';
create table afk_presets(name text primary key, start_time text not null, minutes int not null, zone text not null);
insert into afk_presets values ('Garuda','09:00',30,'Asia/Jakarta'),('Global','09:00',30,'Asia/Jakarta'),('Naga','09:00',30,'Asia/Jakarta');
