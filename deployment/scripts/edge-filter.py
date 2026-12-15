"""Build a separate, atomic nftables guard in front of UFW. No changes to SSH or forwarding."""
import ipaddress
import pathlib
import sys

source = pathlib.Path(sys.argv[1]).read_text().splitlines()
networks = [ipaddress.ip_network(row.split()[1].rstrip(';')) for row in source if row.startswith('set_real_ip_from ')]
print('add table inet zeta_edge')
print('delete table inet zeta_edge')
print('table inet zeta_edge {')
if networks:
    for v in (4, 6):
        entries = ', '.join(str(n) for n in networks if n.version == v)
        if not entries:
            raise ValueError('Cloudflare IP list missing')
        print(f' set cf{v} {{ type ipv{v}_addr; flags interval; elements = {{ {entries} }} }}')
print(' chain origin { type filter hook input priority -10; policy accept;')
print('  iifname "lo" return')
if networks:
    print('  tcp dport { 80, 443 } ip saddr != @cf4 drop')
    print('  tcp dport { 80, 443 } ip6 saddr != @cf6 drop')
print(' }')
print('}')
