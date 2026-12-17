import type { TunnelSettings, VpnNode } from '../types/vpn';

export const DEFAULT_NODES: VpnNode[] = [
  {
    id: 'node-in-bom-01',
    name: 'Mumbai Core 01',
    country: 'India',
    countryCode: 'IN',
    city: 'Mumbai',
    endpointIp: '139.59.42.18',
    port: 51820,
    protocol: 'WireGuard',
    publicKey: 'xTIBA5rboUvnH4htodjb6e697QjLERt1NAB4mZqp8Dg=',
    subnetCidr: '10.8.1.0/24',
    dnsServers: '1.1.1.1, 9.9.9.9',
    latencyMs: 18,
    loadPercent: 24,
    uptimePercent: 99.98,
    bandwidthMbps: 10000,
    maxPeers: 500,
    activePeers: 120,
    status: 'online',
    supportsStreaming: true,
    supportsP2P: false,
    lastHeartbeat: new Date().toISOString(),
  },
  {
    id: 'node-sg-sin-01',
    name: 'Singapore Edge 01',
    country: 'Singapore',
    countryCode: 'SG',
    city: 'Singapore',
    endpointIp: '128.199.184.77',
    port: 51820,
    protocol: 'WireGuard',
    publicKey: '5l3h5c8vN8eO9T9gQ2pP5kL1mN8vR3tW6yZ2xC4bV1A=',
    subnetCidr: '10.8.2.0/24',
    dnsServers: '1.1.1.1, 1.0.0.1',
    latencyMs: 36,
    loadPercent: 31,
    uptimePercent: 99.99,
    bandwidthMbps: 10000,
    maxPeers: 500,
    activePeers: 155,
    status: 'online',
    supportsStreaming: true,
    supportsP2P: true,
    lastHeartbeat: new Date().toISOString(),
  },
  {
    id: 'node-jp-tyo-01',
    name: 'Tokyo Stealth 01',
    country: 'Japan',
    countryCode: 'JP',
    city: 'Tokyo',
    endpointIp: '172.104.98.51',
    port: 443,
    protocol: 'Xray-VLESS',
    publicKey: '9qK2wE4rT6yU8iO0pA2sD4fG6hJ8kL0zX2cV4bN6mQ8=',
    subnetCidr: '10.8.6.0/24',
    dnsServers: '1.1.1.1, 9.9.9.9',
    latencyMs: 84,
    loadPercent: 19,
    uptimePercent: 99.99,
    bandwidthMbps: 5000,
    maxPeers: 350,
    activePeers: 67,
    status: 'online',
    supportsStreaming: true,
    supportsP2P: false,
    lastHeartbeat: new Date().toISOString(),
  },
  {
    id: 'node-ch-zrh-01',
    name: 'Zurich Privacy 01',
    country: 'Switzerland',
    countryCode: 'CH',
    city: 'Zurich',
    endpointIp: '194.233.164.42',
    port: 1194,
    protocol: 'OpenVPN',
    publicKey: '3mN5bV7cX9zL1kJ3hG5fD7sA9pO1iU3yT5rE7wQ9mN2=',
    subnetCidr: '10.8.8.0/24',
    dnsServers: '9.9.9.9, 1.1.1.1',
    latencyMs: 92,
    loadPercent: 22,
    uptimePercent: 99.98,
    bandwidthMbps: 10000,
    maxPeers: 500,
    activePeers: 110,
    status: 'online',
    supportsStreaming: true,
    supportsP2P: true,
    lastHeartbeat: new Date().toISOString(),
  },
  {
    id: 'node-de-fra-01',
    name: 'Frankfurt Vault 01',
    country: 'Germany',
    countryCode: 'DE',
    city: 'Frankfurt',
    endpointIp: '165.227.141.93',
    port: 51820,
    protocol: 'WireGuard',
    publicKey: '7pL9oK1jI3uH5yG7tF9rD1eS3wA5qZ7xC9vB1nM3kL5=',
    subnetCidr: '10.8.3.0/24',
    dnsServers: '9.9.9.9, 149.112.112.112',
    latencyMs: 98,
    loadPercent: 28,
    uptimePercent: 99.97,
    bandwidthMbps: 10000,
    maxPeers: 600,
    activePeers: 168,
    status: 'online',
    supportsStreaming: true,
    supportsP2P: true,
    lastHeartbeat: new Date().toISOString(),
  },
  {
    id: 'node-nl-ams-01',
    name: 'Amsterdam Privacy 01',
    country: 'Netherlands',
    countryCode: 'NL',
    city: 'Amsterdam',
    endpointIp: '188.166.72.119',
    port: 51820,
    protocol: 'WireGuard',
    publicKey: '2wS4xE6dC8rF0vT2gB4yH6nU8jM0iK2oL4pP6qA8zW0=',
    subnetCidr: '10.8.7.0/24',
    dnsServers: '9.9.9.9, 1.1.1.1',
    latencyMs: 106,
    loadPercent: 46,
    uptimePercent: 99.92,
    bandwidthMbps: 10000,
    maxPeers: 500,
    activePeers: 230,
    status: 'online',
    supportsStreaming: false,
    supportsP2P: true,
    lastHeartbeat: new Date().toISOString(),
  },
  {
    id: 'node-gb-lon-01',
    name: 'London Dock 01',
    country: 'United Kingdom',
    countryCode: 'GB',
    city: 'London',
    endpointIp: '178.62.94.205',
    port: 51820,
    protocol: 'WireGuard',
    publicKey: '4cV6bN8mM0kL2jH4gF6dS8aP0oI2uY4tR6eW8qZ0xC2=',
    subnetCidr: '10.8.4.0/24',
    dnsServers: '1.1.1.1, 9.9.9.9',
    latencyMs: 112,
    loadPercent: 42,
    uptimePercent: 99.94,
    bandwidthMbps: 5000,
    maxPeers: 400,
    activePeers: 168,
    status: 'online',
    supportsStreaming: true,
    supportsP2P: false,
    lastHeartbeat: new Date().toISOString(),
  },
  {
    id: 'node-us-nyc-01',
    name: 'New York Relay 01',
    country: 'United States',
    countryCode: 'US',
    city: 'New York',
    endpointIp: '159.203.112.64',
    port: 51820,
    protocol: 'WireGuard',
    publicKey: '8zX0cV2bN4mQ6wE8rT0yU2iO4pA6sD8fG0hJ2kL4mN6=',
    subnetCidr: '10.8.5.0/24',
    dnsServers: '1.1.1.1, 1.0.0.1',
    latencyMs: 146,
    loadPercent: 39,
    uptimePercent: 99.95,
    bandwidthMbps: 10000,
    maxPeers: 600,
    activePeers: 234,
    status: 'online',
    supportsStreaming: true,
    supportsP2P: true,
    lastHeartbeat: new Date().toISOString(),
  },
];

function generateCurve25519PrivateKeyBase64(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  // RFC 7748 Curve25519 scalar clamping
  bytes[0] &= 248;
  bytes[31] &= 127;
  bytes[31] |= 64;
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

export function buildStandaloneWireGuardConfig(
  node: VpnNode,
  settings: TunnelSettings
): { assignedIp: string; wireguardConfig: string } {
  const subnetPrefix = node.subnetCidr.split('.').slice(0, 3).join('.');
  const assignedIp = `${subnetPrefix}.${30 + Math.floor(Math.random() * 200)}/32`;
  const splitBypassLan = settings.splitTunnelMode === 'bypass_local';
  const allowedIps = splitBypassLan
    ? '0.0.0.0/5, 8.0.0.0/7, 11.0.0.0/8, 12.0.0.0/6, 16.0.0.0/4, 32.0.0.0/3, 64.0.0.0/2, 128.0.0.0/3, 160.0.0.0/5, 168.0.0.0/6, 172.0.0.0/12, 172.32.0.0/11, 172.64.0.0/10, 172.128.0.0/9, 173.0.0.0/8, 174.0.0.0/7, 176.0.0.0/4, 192.0.0.0/9, 192.128.0.0/11, 192.160.0.0/13, 192.169.0.0/16, 192.170.0.0/15, 192.172.0.0/14, 192.176.0.0/12, 192.192.0.0/10, 193.0.0.0/8, 194.0.0.0/7, 196.0.0.0/6, 200.0.0.0/5, 208.0.0.0/4, 224.0.0.0/3'
    : settings.ipv6LeakProtection
      ? '0.0.0.0/0, ::/0'
      : '0.0.0.0/0';
  const dnsLine = settings.dnsLeakProtection ? node.dnsServers : '1.1.1.1';
  const privateKey = generateCurve25519PrivateKeyBase64();

  const wireguardConfig = [
    `[Interface]`,
    `PrivateKey = ${privateKey}`,
    `Address = ${assignedIp}`,
    `DNS = ${dnsLine}`,
    `MTU = 1420`,
    ...(settings.splitTunnelApps.length > 0
      ? [`ExcludedApplications = ${settings.splitTunnelApps.join(', ')}`]
      : []),
    ``,
    `[Peer]`,
    `PublicKey = ${node.publicKey}`,
    `AllowedIPs = ${allowedIps}`,
    `Endpoint = ${node.endpointIp}:${node.port}`,
    `PersistentKeepalive = 25`,
  ].join('\n');

  return { assignedIp, wireguardConfig };
}
