create table account_products(id serial primary key, name text not null unique, description text not null default '', price integer check(price>0), active boolean not null default false);
insert into account_products(name,description,price,active) values
('DigitalOcean 3 Droplet','Akun cloud dengan batas yang ditetapkan penjual.',25000,true),
('DigitalOcean 10 Droplet','Akun cloud dengan batas yang ditetapkan penjual.',45000,true),
('Linode','Akun cloud yang disediakan penjual.',55000,true),
('Civo Cloud','Akun cloud yang disediakan penjual.',65000,true),
('Azure','Akun cloud yang disediakan penjual.',55000,true),
('AWS','Harga dan spesifikasi ditetapkan admin.',null,false);
create table account_orders(id uuid primary key,uid integer not null references users, product integer not null references account_products,price integer not null check(price>0),payment text not null check(payment in ('wallet','qris')), invoice uuid unique references invoices,status text not null check(status in ('pending','delivered','refunded')),created timestamptz not null default now());
create table account_stock(id uuid primary key,product integer not null references account_products,secret jsonb not null,order_id uuid unique references account_orders,created timestamptz not null default now());
create index account_stock_available on account_stock(product,created) where order_id is null;
create index account_order_owner on account_orders(uid,created desc);
alter table invoices drop constraint invoices_kind_check;
alter table invoices add constraint invoices_kind_check check(kind in ('package','topup','vps','cloud_account'));
alter table wallet_entries drop constraint wallet_entries_check;
alter table wallet_entries add column account_order uuid references account_orders;
alter table wallet_entries add constraint wallet_entries_check check (
 (kind='topup' and amount>0 and invoice is not null and pid is null and aid is null and vps_order is null and account_order is null)
 or (kind='purchase' and amount<0 and invoice is null and pid is not null and aid is null and vps_order is null and account_order is null)
 or (kind='credit' and amount>0 and invoice is null and pid is null and aid is not null and vps_order is null and account_order is null)
 or (vps_order is not null and account_order is null and invoice is null and pid is null and aid is null and ((kind in ('vps','renew') and amount<0) or (kind='refund' and amount>0)))
 or (account_order is not null and vps_order is null and invoice is null and pid is null and aid is null and ((kind='account_purchase' and amount<0) or (kind='account_refund' and amount>0)))
);
create unique index account_wallet_once on wallet_entries(account_order,kind) where account_order is not null;
