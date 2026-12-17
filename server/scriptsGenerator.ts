import type { WhiteLabelConfig } from '../src/types/vpn.ts';

export function buildLinuxNodeSetupScript(config: WhiteLabelConfig, options?: {
  wgPort?: number;
  subnetCidr?: string;
  controlPlaneUrl?: string;
}): string {
  const wgPort = options?.wgPort ?? 51820;
  const subnetCidr = options?.subnetCidr ?? '10.8.0.0/24';
  const gatewayIp = subnetCidr.replace(/\.\d+\/\d+$/, '.1/24');
  const controlUrl = options?.controlPlaneUrl || `https://${config.domain}`;
  const slug = config.shortName.toLowerCase().replace(/[^a-z0-9]/g, '') || 'whitelabelvpn';

  return `#!/usr/bin/env bash
# ==============================================================================
# ${config.brandName} - Automated Ubuntu 22.04/24.04 & Debian 12 VPN Node Installer
# Protocols: WireGuard (ChaCha20-Poly1305) + Unbound DNS (Zero DNS Leak)
# Security: UFW Kill-Switch rules, IPv6 leak hardening, No-Logs journald mode
# ==============================================================================
set -euo pipefail

if [[ $EUID -ne 0 ]]; then
  echo "Error: Run this script as root (sudo bash setup-vpn-node.sh)"
  exit 1
fi

WG_PORT="${wgPort}"
WG_SUBNET="${subnetCidr}"
WG_GATEWAY="${gatewayIp}"
WAN_IFACE="$(ip -4 route ls | awk '/default/ {print $5; exit}')"

echo "[1/6] Updating system packages and installing WireGuard, Unbound, UFW..."
apt-get update -y
DEBIAN_FRONTEND=noninteractive apt-get install -y wireguard wireguard-tools qrencode ufw unbound curl jq

echo "[2/6] Hardening kernel sysctl (IPv4 forwarding + IPv6 leak prevention)..."
cat <<EOF > /etc/sysctl.d/99-${slug}-vpn.conf
net.ipv4.ip_forward = 1
net.ipv6.conf.all.disable_ipv6 = 1
net.ipv6.conf.default.disable_ipv6 = 1
net.core.default_qdisc = fq
net.ipv4.tcp_congestion_control = bbr
EOF
sysctl --system

echo "[3/6] Generating Curve25519 WireGuard server keys..."
mkdir -p /etc/wireguard
chmod 700 /etc/wireguard
if [[ ! -f /etc/wireguard/server_private.key ]]; then
  wg genkey | tee /etc/wireguard/server_private.key | wg pubkey > /etc/wireguard/server_public.key
  chmod 600 /etc/wireguard/server_private.key
fi
SERVER_PRIV_KEY="$(cat /etc/wireguard/server_private.key)"
SERVER_PUB_KEY="$(cat /etc/wireguard/server_public.key)"

echo "[4/6] Configuring /etc/wireguard/wg0.conf with NAT & DNS rules..."
cat <<EOF > /etc/wireguard/wg0.conf
[Interface]
Address = \${WG_GATEWAY}
ListenPort = \${WG_PORT}
PrivateKey = \${SERVER_PRIV_KEY}
SaveConfig = false
MTU = 1420

# Enable NAT MASQUERADE and enforce strict forwarding
PostUp = iptables -A FORWARD -i wg0 -j ACCEPT; iptables -A FORWARD -o wg0 -j ACCEPT; iptables -t nat -A POSTROUTING -s \${WG_SUBNET} -o \${WAN_IFACE} -j MASQUERADE
PostDown = iptables -D FORWARD -i wg0 -j ACCEPT; iptables -D FORWARD -o wg0 -j ACCEPT; iptables -t nat -D POSTROUTING -s \${WG_SUBNET} -o \${WAN_IFACE} -j MASQUERADE
EOF
chmod 600 /etc/wireguard/wg0.conf

echo "[5/6] Configuring local Unbound recursive DNS (zero third-party DNS leaks)..."
cat <<EOF > /etc/unbound/unbound.conf.d/${slug}-dns.conf
server:
  interface: 10.8.0.1
  interface: 127.0.0.1
  access-control: \${WG_SUBNET} allow
  verbosity: 0
  log-queries: no
  log-replies: no
  hide-identity: yes
  hide-version: yes
  qname-minimisation: yes
  do-ip6: no
EOF
systemctl enable --now unbound

echo "[6/6] Applying UFW firewall rules & starting WireGuard..."
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp comment 'SSH'
ufw allow \${WG_PORT}/udp comment '${config.shortName} WireGuard'
ufw --force enable

# Ephemeral volatile logs only (No-Logs compliance)
mkdir -p /etc/systemd/journald.conf.d
cat <<EOF > /etc/systemd/journald.conf.d/no-logs.conf
[Journal]
Storage=volatile
RuntimeMaxUse=16M
EOF
systemctl restart systemd-journald

systemctl enable --now wg-quick@wg0

echo "=================================================================="
echo "${config.brandName} Node Ready!"
echo "Public Key : \${SERVER_PUB_KEY}"
echo "Listen Port: \${WG_PORT}/udp"
echo "WAN Iface  : \${WAN_IFACE}"
echo "Control API: ${controlUrl}"
echo "=================================================================="
`;
}

export function buildXrayVlessTemplate(config: WhiteLabelConfig): string {
  return JSON.stringify(
    {
      _comment: `${config.brandName} Xray-VLESS + Reality Stealth Fallback Config`,
      log: {
        loglevel: 'none',
      },
      inbounds: [
        {
          port: 443,
          protocol: 'vless',
          settings: {
            clients: [
              {
                id: 'REPLACE_WITH_USER_UUID_V4',
                flow: 'xtls-rprx-vision',
              },
            ],
            decryption: 'none',
          },
          streamSettings: {
            network: 'tcp',
            security: 'reality',
            realitySettings: {
              show: false,
              dest: 'www.cloudflare.com:443',
              xver: 0,
              serverNames: ['www.cloudflare.com', config.domain],
              privateKey: 'REPLACE_WITH_X25519_PRIVATE_KEY',
              shortIds: ['a1b2c3d4'],
            },
          },
        },
      ],
      outbounds: [
        {
          protocol: 'freedom',
          tag: 'direct',
        },
        {
          protocol: 'blackhole',
          tag: 'block',
        },
      ],
    },
    null,
    2
  );
}

export function buildProductionSchemaSql(config: WhiteLabelConfig): string {
  return `-- ${config.brandName} (${config.domain}) Production PostgreSQL Schema
-- Privacy-by-Design: Zero browsing history, zero DNS query logs, zero session traffic logs.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE brands (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_name TEXT NOT NULL,
  domain TEXT UNIQUE NOT NULL,
  accent_color VARCHAR(7) NOT NULL DEFAULT '${config.accentColor}',
  theme_mode VARCHAR(10) NOT NULL DEFAULT '${config.themeMode}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID REFERENCES brands(id) ON DELETE CASCADE,
  email TEXT UNIQUE,
  phone TEXT UNIQUE,
  plan VARCHAR(20) NOT NULL CHECK (plan IN ('free', 'pro', 'enterprise')),
  max_devices INT NOT NULL DEFAULT 2,
  bandwidth_limit_gb INT NOT NULL DEFAULT 20,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE vpn_nodes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  country_code CHAR(2) NOT NULL,
  city TEXT NOT NULL,
  endpoint_ip INET NOT NULL,
  listen_port INT NOT NULL DEFAULT 51820,
  protocol VARCHAR(20) NOT NULL DEFAULT 'WireGuard',
  public_key TEXT NOT NULL,
  subnet_cidr CIDR NOT NULL,
  max_peers INT NOT NULL DEFAULT 500,
  active_peers INT NOT NULL DEFAULT 0,
  latency_ms INT NOT NULL DEFAULT 25,
  load_percent INT NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'online',
  last_heartbeat TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE device_peers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  node_id UUID NOT NULL REFERENCES vpn_nodes(id) ON DELETE CASCADE,
  device_name TEXT NOT NULL,
  platform VARCHAR(20) NOT NULL,
  public_key TEXT UNIQUE NOT NULL,
  assigned_ip INET NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_peers_user ON device_peers(user_id);
CREATE INDEX idx_nodes_health ON vpn_nodes(status, load_percent, latency_ms);
`;
}

export function buildDockerComposeYaml(config: WhiteLabelConfig): string {
  const slug = config.shortName.toLowerCase().replace(/[^a-z0-9]/g, '') || 'whitelabelvpn';
  return `# ${config.brandName} Production Control Plane Stack
services:
  control-plane:
    build: .
    container_name: ${slug}-control-plane
    restart: unless-stopped
    ports:
      - "3000:3000"
    environment:
      - NODE_ENV=production
      - APP_URL=https://${config.domain}
      - ADMIN_PASSCODE=\${ADMIN_PASSCODE}
      - SESSION_SECRET=\${SESSION_SECRET}
    volumes:
      - ./data:/app/data
    depends_on:
      - postgres

  postgres:
    image: postgres:16-alpine
    container_name: ${slug}-postgres
    restart: unless-stopped
    environment:
      - POSTGRES_DB=${slug}_vpn
      - POSTGRES_USER=${slug}_admin
      - POSTGRES_PASSWORD=\${POSTGRES_PASSWORD}
    volumes:
      - pgdata:/var/lib/postgresql/data

  caddy:
    image: caddy:2-alpine
    container_name: ${slug}-proxy
    restart: unless-stopped
    ports:
      - "80:80"
      - "443:443"
    command: caddy reverse-proxy --from ${config.domain} --to control-plane:3000

volumes:
  pgdata:
`;
}
