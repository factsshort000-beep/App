#!/usr/bin/env bash
# ==============================================================================
# AeroPulse VPN (com.aeropulse.vpn) — Ubuntu 22.04/24.04 & Debian 12 Node Setup
# Installs: WireGuard (ChaCha20-Poly1305) + Unbound DNS + UFW + NAT + BBR
# Privacy: Zero-logs volatile journald + IPv6 leak hardening
# ==============================================================================
set -euo pipefail

if [[ $EUID -ne 0 ]]; then
  echo "Run as root: sudo bash setup-aeropulse-node.sh"
  exit 1
fi

WG_PORT="${WG_PORT:-51820}"
WG_SUBNET="${WG_SUBNET:-10.8.0.0/24}"
WG_GATEWAY="${WG_GATEWAY:-10.8.0.1/24}"
WAN_IFACE="$(ip -4 route ls | awk '/default/ {print $5; exit}')"

echo "[1/6] Installing WireGuard, Unbound DNS, and UFW..."
apt-get update -y
DEBIAN_FRONTEND=noninteractive apt-get install -y wireguard wireguard-tools qrencode ufw unbound curl

echo "[2/6] Enabling IPv4 forwarding, BBR congestion control, and IPv6 leak protection..."
cat <<EOF > /etc/sysctl.d/99-aeropulse-vpn.conf
net.ipv4.ip_forward = 1
net.ipv6.conf.all.disable_ipv6 = 1
net.ipv6.conf.default.disable_ipv6 = 1
net.core.default_qdisc = fq
net.ipv4.tcp_congestion_control = bbr
EOF
sysctl --system

echo "[3/6] Generating WireGuard Curve25519 keys..."
mkdir -p /etc/wireguard && chmod 700 /etc/wireguard
if [[ ! -f /etc/wireguard/server_private.key ]]; then
  wg genkey | tee /etc/wireguard/server_private.key | wg pubkey > /etc/wireguard/server_public.key
  chmod 600 /etc/wireguard/server_private.key
fi
SERVER_PRIV="$(cat /etc/wireguard/server_private.key)"
SERVER_PUB="$(cat /etc/wireguard/server_public.key)"

echo "[4/6] Writing /etc/wireguard/wg0.conf with NAT MASQUERADE..."
cat <<EOF > /etc/wireguard/wg0.conf
[Interface]
Address = ${WG_GATEWAY}
ListenPort = ${WG_PORT}
PrivateKey = ${SERVER_PRIV}
SaveConfig = false
MTU = 1420

PostUp = iptables -A FORWARD -i wg0 -j ACCEPT; iptables -A FORWARD -o wg0 -j ACCEPT; iptables -t nat -A POSTROUTING -s ${WG_SUBNET} -o ${WAN_IFACE} -j MASQUERADE
PostDown = iptables -D FORWARD -i wg0 -j ACCEPT; iptables -D FORWARD -o wg0 -j ACCEPT; iptables -t nat -D POSTROUTING -s ${WG_SUBNET} -o ${WAN_IFACE} -j MASQUERADE
EOF
chmod 600 /etc/wireguard/wg0.conf

echo "[5/6] Configuring local Unbound DNS resolver (Zero DNS Leak)..."
cat <<EOF > /etc/unbound/unbound.conf.d/aeropulse-dns.conf
server:
  interface: 10.8.0.1
  interface: 127.0.0.1
  access-control: ${WG_SUBNET} allow
  verbosity: 0
  log-queries: no
  log-replies: no
  hide-identity: yes
  hide-version: yes
  qname-minimisation: yes
  do-ip6: no
EOF
systemctl enable --now unbound

echo "[6/6] Enabling UFW Firewall, volatile logs, and WireGuard service..."
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp comment 'SSH'
ufw allow ${WG_PORT}/udp comment 'AeroPulse WireGuard'
ufw --force enable

mkdir -p /etc/systemd/journald.conf.d
cat <<EOF > /etc/systemd/journald.conf.d/aeropulse-nologs.conf
[Journal]
Storage=volatile
RuntimeMaxUse=16M
EOF
systemctl restart systemd-journald
systemctl enable --now wg-quick@wg0

echo "=================================================================="
echo "AeroPulse VPN Node Online!"
echo "Server Public Key : ${SERVER_PUB}"
echo "Endpoint Port     : ${WG_PORT}/udp"
echo "WAN Interface     : ${WAN_IFACE}"
echo "=================================================================="
