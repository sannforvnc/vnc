create table edge_policy(id int primary key check(id=1),enabled boolean default false,requested timestamptz,applied timestamptz,active boolean default false,ranges int default 0);
insert into edge_policy(id) values(1);
