alter table vps_instances add column ssh_reachable boolean,add column ssh_checked timestamptz;
create index vps_events_order on vps_events(order_id,created);
