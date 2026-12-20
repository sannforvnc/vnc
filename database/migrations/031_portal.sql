create table portal_content(
 id int primary key check(id=1),
 headline text not null default 'Game Java favoritmu, selalu siap dimainkan.',
 contact text not null default '',
 founded_year int check(founded_year between 1900 and 9999),
 announcement text not null default ''
);
insert into portal_content(id) values(1);
alter table fintar_creates add column attempts integer not null default 0,
 add column retry_at timestamptz, add column last_error text;
