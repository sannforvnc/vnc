-- One VPN address per customer. Peer provisioning remains under administrator control.
alter table users add column vpn_ip inet unique;
alter table users add constraint users_vpn_ipv4_host check (vpn_ip is null or (family(vpn_ip) = 4 and masklen(vpn_ip) = 32));
