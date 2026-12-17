import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { generateWireGuardKeyPair } from './crypto.ts';
import type {
  AdMobConfig,
  DevicePeer,
  VpnNode,
  VpnPlanId,
  VpnUser,
  WhiteLabelConfig,
} from '../src/types/vpn.ts';

export const DEFAULT_ADMOB_CONFIG: AdMobConfig = {
  enabled: true,
  androidAppId: 'ca-app-pub-8270222141185971~0000000000',
  iosAppId: 'ca-app-pub-8270222141185971~0000000000',
  bannerAdUnitId: 'ca-app-pub-8270222141185971/9936200346',
  rewardedAdUnitId: 'ca-app-pub-8270222141185971/2274421455',
  interstitialAdUnitId: 'ca-app-pub-8270222141185971/9277457898',
  requireRewardedOnConnect: true,
  interstitialCooldownSec: 90,
  interstitialOnServerSwitch: true,
  interstitialOnDisconnect: true,
};

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.resolve(DATA_DIR, 'vpn_platform.db');
if (!DB_PATH.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid database path resolution');
}

export const db = new DatabaseSync(DB_PATH);

export function initDatabase(): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS white_label_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      brand_name TEXT NOT NULL,
      short_name TEXT NOT NULL,
      tagline TEXT NOT NULL,
      domain TEXT NOT NULL,
      support_email TEXT NOT NULL,
      accent_color TEXT NOT NULL,
      theme_mode TEXT NOT NULL,
      logo_style TEXT NOT NULL,
      default_language TEXT NOT NULL,
      no_logs_statement TEXT NOT NULL,
      admob_json TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_credentials (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      passcode_hash TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      identifier TEXT UNIQUE NOT NULL,
      auth_type TEXT NOT NULL,
      plan TEXT NOT NULL,
      max_devices INTEGER NOT NULL,
      bandwidth_limit_gb INTEGER NOT NULL,
      bandwidth_used_mb REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS otp_challenges (
      identifier TEXT PRIMARY KEY,
      code_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS vpn_nodes (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      country TEXT NOT NULL,
      country_code TEXT NOT NULL,
      city TEXT NOT NULL,
      endpoint_ip TEXT NOT NULL,
      port INTEGER NOT NULL,
      protocol TEXT NOT NULL,
      public_key TEXT NOT NULL,
      subnet_cidr TEXT NOT NULL,
      dns_servers TEXT NOT NULL,
      latency_ms INTEGER NOT NULL,
      load_percent INTEGER NOT NULL,
      uptime_percent REAL NOT NULL,
      bandwidth_mbps INTEGER NOT NULL,
      max_peers INTEGER NOT NULL,
      active_peers INTEGER NOT NULL,
      status TEXT NOT NULL,
      supports_streaming INTEGER NOT NULL DEFAULT 1,
      supports_p2p INTEGER NOT NULL DEFAULT 0,
      last_heartbeat TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS device_peers (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      node_id TEXT NOT NULL,
      device_name TEXT NOT NULL,
      platform TEXT NOT NULL,
      public_key TEXT NOT NULL,
      assigned_ip TEXT NOT NULL,
      last_handshake TEXT,
      rx_bytes INTEGER NOT NULL DEFAULT 0,
      tx_bytes INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (node_id) REFERENCES vpn_nodes(id) ON DELETE CASCADE
    );
  `);

  // Safe schema migration for existing SQLite databases
  const cols = db.prepare('PRAGMA table_info(white_label_config)').all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === 'admob_json')) {
    db.exec(`ALTER TABLE white_label_config ADD COLUMN admob_json TEXT NOT NULL DEFAULT ''`);
  }

  seedInitialData();
}

function seedInitialData(): void {
  const now = new Date().toISOString();

  const existingBrand = db
    .prepare('SELECT id, brand_name FROM white_label_config WHERE id = 1')
    .get() as { id: number; brand_name: string } | undefined;

  if (!existingBrand) {
    db.prepare(`
      INSERT INTO white_label_config (
        id, brand_name, short_name, tagline, domain, support_email,
        accent_color, theme_mode, logo_style, default_language, no_logs_statement, admob_json, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'AeroPulse VPN',
      'AeroPulse',
      'Fast, private WireGuard encrypted tunnel.',
      'vpn.aeropulse.app',
      'support@aeropulse.app',
      '#0284C7',
      'light',
      'shield',
      'en',
      'Strict zero-logs policy: no DNS queries, no browsing history, and no source IP timestamps are stored.',
      JSON.stringify(DEFAULT_ADMOB_CONFIG),
      now
    );
  } else if (existingBrand.brand_name === 'VeloShield VPN') {
    db.prepare(`
      UPDATE white_label_config
      SET brand_name = ?, short_name = ?, tagline = ?, domain = ?, support_email = ?, theme_mode = ?, admob_json = ?, updated_at = ?
      WHERE id = 1
    `).run(
      'AeroPulse VPN',
      'AeroPulse',
      'Fast, private WireGuard encrypted tunnel.',
      'vpn.aeropulse.app',
      'support@aeropulse.app',
      'light',
      JSON.stringify(DEFAULT_ADMOB_CONFIG),
      now
    );
  }

  const nodeCountRow = db.prepare('SELECT COUNT(*) as cnt FROM vpn_nodes').get() as { cnt: number };
  if (nodeCountRow.cnt === 0) {
    const seedNodes = [
      {
        id: 'node-in-bom-01',
        name: 'Mumbai Core 01',
        country: 'India',
        countryCode: 'IN',
        city: 'Mumbai',
        endpointIp: '139.59.42.18',
        port: 51820,
        protocol: 'WireGuard',
        subnetCidr: '10.8.1.0/24',
        dnsServers: '1.1.1.1, 9.9.9.9',
        latencyMs: 18,
        loadPercent: 24,
        uptimePercent: 99.98,
        bandwidthMbps: 10000,
        maxPeers: 500,
        activePeers: 120,
        status: 'online',
        streaming: 1,
        p2p: 0,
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
        subnetCidr: '10.8.2.0/24',
        dnsServers: '1.1.1.1, 1.0.0.1',
        latencyMs: 36,
        loadPercent: 31,
        uptimePercent: 99.99,
        bandwidthMbps: 10000,
        maxPeers: 500,
        activePeers: 155,
        status: 'online',
        streaming: 1,
        p2p: 1,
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
        subnetCidr: '10.8.3.0/24',
        dnsServers: '9.9.9.9, 149.112.112.112',
        latencyMs: 98,
        loadPercent: 28,
        uptimePercent: 99.97,
        bandwidthMbps: 10000,
        maxPeers: 600,
        activePeers: 168,
        status: 'online',
        streaming: 1,
        p2p: 1,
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
        subnetCidr: '10.8.4.0/24',
        dnsServers: '1.1.1.1, 9.9.9.9',
        latencyMs: 112,
        loadPercent: 42,
        uptimePercent: 99.94,
        bandwidthMbps: 5000,
        maxPeers: 400,
        activePeers: 168,
        status: 'online',
        streaming: 1,
        p2p: 0,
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
        subnetCidr: '10.8.5.0/24',
        dnsServers: '1.1.1.1, 1.0.0.1',
        latencyMs: 146,
        loadPercent: 39,
        uptimePercent: 99.95,
        bandwidthMbps: 10000,
        maxPeers: 600,
        activePeers: 234,
        status: 'online',
        streaming: 1,
        p2p: 1,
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
        subnetCidr: '10.8.6.0/24',
        dnsServers: '1.1.1.1, 9.9.9.9',
        latencyMs: 84,
        loadPercent: 19,
        uptimePercent: 99.99,
        bandwidthMbps: 5000,
        maxPeers: 350,
        activePeers: 67,
        status: 'online',
        streaming: 1,
        p2p: 0,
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
        subnetCidr: '10.8.7.0/24',
        dnsServers: '9.9.9.9, 1.1.1.1',
        latencyMs: 106,
        loadPercent: 46,
        uptimePercent: 99.92,
        bandwidthMbps: 10000,
        maxPeers: 500,
        activePeers: 230,
        status: 'online',
        streaming: 0,
        p2p: 1,
      },
    ];

    const insertNode = db.prepare(`
      INSERT INTO vpn_nodes (
        id, name, country, country_code, city, endpoint_ip, port, protocol,
        public_key, subnet_cidr, dns_servers, latency_ms, load_percent,
        uptime_percent, bandwidth_mbps, max_peers, active_peers, status,
        supports_streaming, supports_p2p, last_heartbeat
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const node of seedNodes) {
      const keys = generateWireGuardKeyPair();
      insertNode.run(
        node.id,
        node.name,
        node.country,
        node.countryCode,
        node.city,
        node.endpointIp,
        node.port,
        node.protocol,
        keys.publicKey,
        node.subnetCidr,
        node.dnsServers,
        node.latencyMs,
        node.loadPercent,
        node.uptimePercent,
        node.bandwidthMbps,
        node.maxPeers,
        node.activePeers,
        node.status,
        node.streaming,
        node.p2p,
        now
      );
    }
  }

  // Ensure an OpenVPN node exists for Protocol Switcher support on existing DBs
  const hasOpenVpn = db.prepare(`SELECT id FROM vpn_nodes WHERE protocol = 'OpenVPN' LIMIT 1`).get();
  if (!hasOpenVpn) {
    const ovpnKeys = generateWireGuardKeyPair();
    db.prepare(`
      INSERT OR IGNORE INTO vpn_nodes (
        id, name, country, country_code, city, endpoint_ip, port, protocol,
        public_key, subnet_cidr, dns_servers, latency_ms, load_percent,
        uptime_percent, bandwidth_mbps, max_peers, active_peers, status,
        supports_streaming, supports_p2p, last_heartbeat
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'node-ch-zrh-01',
      'Zurich Privacy 01',
      'Switzerland',
      'CH',
      'Zurich',
      '194.233.164.42',
      1194,
      'OpenVPN',
      ovpnKeys.publicKey,
      '10.8.8.0/24',
      '9.9.9.9, 1.1.1.1',
      92,
      22,
      99.98,
      10000,
      500,
      110,
      'online',
      1,
      1,
      now
    );
  }

  const userCountRow = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
  if (userCountRow.cnt === 0) {
    const demoUsers = [
      {
        id: 'usr-demo-pro',
        identifier: 'founder@veloshield.example',
        authType: 'email',
        plan: 'pro',
        maxDevices: 5,
        bandwidthLimitGb: 500,
        bandwidthUsedMb: 18420,
      },
      {
        id: 'usr-demo-ent',
        identifier: '+919876543210',
        authType: 'phone',
        plan: 'enterprise',
        maxDevices: 15,
        bandwidthLimitGb: 2000,
        bandwidthUsedMb: 64150,
      },
      {
        id: 'usr-demo-free',
        identifier: 'guest@veloshield.example',
        authType: 'email',
        plan: 'free',
        maxDevices: 2,
        bandwidthLimitGb: 20,
        bandwidthUsedMb: 3420,
      },
    ];

    const insertUser = db.prepare(`
      INSERT INTO users (id, identifier, auth_type, plan, max_devices, bandwidth_limit_gb, bandwidth_used_mb, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)
    `);

    for (const u of demoUsers) {
      insertUser.run(
        u.id,
        u.identifier,
        u.authType,
        u.plan,
        u.maxDevices,
        u.bandwidthLimitGb,
        u.bandwidthUsedMb,
        now
      );
    }

    const demoKeys = generateWireGuardKeyPair();
    db.prepare(`
      INSERT INTO device_peers (id, user_id, node_id, device_name, platform, public_key, assigned_ip, last_handshake, rx_bytes, tx_bytes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'peer-' + crypto.randomUUID().slice(0, 8),
      'usr-demo-pro',
      'node-in-bom-01',
      'Pixel 9 Pro',
      'Android',
      demoKeys.publicKey,
      '10.8.1.12/32',
      now,
      482312000,
      129412000,
      now
    );
  }
}

export const PLAN_LIMITS: Record<VpnPlanId, { maxDevices: number; bandwidthLimitGb: number }> = {
  free: { maxDevices: 2, bandwidthLimitGb: 20 },
  pro: { maxDevices: 5, bandwidthLimitGb: 500 },
  enterprise: { maxDevices: 15, bandwidthLimitGb: 2000 },
};

export function getWhiteLabelConfig(): WhiteLabelConfig {
  const row = db.prepare('SELECT * FROM white_label_config WHERE id = 1').get() as Record<string, unknown>;
  let admob: AdMobConfig = { ...DEFAULT_ADMOB_CONFIG };
  if (typeof row.admob_json === 'string' && row.admob_json.trim()) {
    try {
      const parsed = JSON.parse(row.admob_json) as Partial<AdMobConfig>;
      admob = { ...DEFAULT_ADMOB_CONFIG, ...parsed };
    } catch {
      admob = { ...DEFAULT_ADMOB_CONFIG };
    }
  }
  return {
    brandName: String(row.brand_name),
    shortName: String(row.short_name),
    tagline: String(row.tagline),
    domain: String(row.domain),
    supportEmail: String(row.support_email),
    accentColor: String(row.accent_color),
    themeMode: (row.theme_mode === 'light' ? 'light' : 'dark'),
    logoStyle: (row.logo_style === 'lock' || row.logo_style === 'globe' ? row.logo_style : 'shield'),
    defaultLanguage: (row.default_language === 'hi' ? 'hi' : 'en'),
    noLogsStatement: String(row.no_logs_statement),
    admob,
  };
}

export function getAllNodes(): VpnNode[] {
  const rows = db.prepare('SELECT * FROM vpn_nodes ORDER BY latency_ms ASC').all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    country: String(r.country),
    countryCode: String(r.country_code),
    city: String(r.city),
    endpointIp: String(r.endpoint_ip),
    port: Number(r.port),
    protocol: String(r.protocol) as VpnNode['protocol'],
    publicKey: String(r.public_key),
    subnetCidr: String(r.subnet_cidr),
    dnsServers: String(r.dns_servers),
    latencyMs: Number(r.latency_ms),
    loadPercent: Number(r.load_percent),
    uptimePercent: Number(r.uptime_percent),
    bandwidthMbps: Number(r.bandwidth_mbps),
    maxPeers: Number(r.max_peers),
    activePeers: Number(r.active_peers),
    status: String(r.status) as VpnNode['status'],
    supportsStreaming: Boolean(r.supports_streaming),
    supportsP2P: Boolean(r.supports_p2p),
    lastHeartbeat: String(r.last_heartbeat),
  }));
}

export function getUserById(userId: string): VpnUser | null {
  const r = db.prepare(`
    SELECT u.*, (SELECT COUNT(*) FROM device_peers p WHERE p.user_id = u.id) as active_devices_count
    FROM users u WHERE u.id = ?
  `).get(userId) as Record<string, unknown> | undefined;
  if (!r) return null;
  return {
    id: String(r.id),
    identifier: String(r.identifier),
    authType: r.auth_type === 'phone' ? 'phone' : 'email',
    plan: String(r.plan) as VpnPlanId,
    maxDevices: Number(r.max_devices),
    activeDevicesCount: Number(r.active_devices_count),
    bandwidthLimitGb: Number(r.bandwidth_limit_gb),
    bandwidthUsedMb: Number(r.bandwidth_used_mb),
    status: r.status === 'suspended' ? 'suspended' : 'active',
    createdAt: String(r.created_at),
  };
}

export function getPeersForUser(userId: string): DevicePeer[] {
  const rows = db.prepare(`
    SELECT p.*, n.name as node_name, n.country_code as node_country_code
    FROM device_peers p
    LEFT JOIN vpn_nodes n ON p.node_id = n.id
    WHERE p.user_id = ?
    ORDER BY p.created_at DESC
  `).all(userId) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    userId: String(r.user_id),
    nodeId: String(r.node_id),
    nodeName: r.node_name ? String(r.node_name) : undefined,
    nodeCountryCode: r.node_country_code ? String(r.node_country_code) : undefined,
    deviceName: String(r.device_name),
    platform: String(r.platform) as DevicePeer['platform'],
    publicKey: String(r.public_key),
    assignedIp: String(r.assigned_ip),
    lastHandshake: r.last_handshake ? String(r.last_handshake) : null,
    rxBytes: Number(r.rx_bytes),
    txBytes: Number(r.tx_bytes),
    createdAt: String(r.created_at),
  }));
}
