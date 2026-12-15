alter table users add column vnc_ip_lock boolean not null default true;
create table user_vnc_ips(id serial primary key,uid int not null references users on delete cascade,ip inet not null,label text,added timestamptz not null default now(),expires timestamptz not null,unique(uid,ip));
create table session_vnc_ips(ip_id int references user_vnc_ips on delete cascade,instance uuid references emulator_instances on delete cascade,expires timestamptz not null,primary key(ip_id,instance));
