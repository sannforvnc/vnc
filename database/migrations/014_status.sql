create table region_samples(region text,minute timestamptz,online boolean not null,primary key(region,minute));
create index sample_time on region_samples(minute);
create table region_waitlist(uid int references users on delete cascade,region text,primary key(uid,region));
create table service_updates(id serial primary key,message text not null,created timestamptz default now());
