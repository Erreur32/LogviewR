/**
 * Shapes of the BanviewR read API (v0.33.0), as forwarded by /api/banviewr.
 * Every answer carries ok: true; errors come as { ok: false, code, error }.
 */

export interface IpGeo {
  country: string | null;
  asn: number | null;
  org: string | null;
  city?: string | null;
  lat?: number | null;
  lon?: number | null;
}

export interface LocatedBan {
  ip: string;
  /** "<host>/<jail>" in the global view */
  jail: string;
  bannedAt: string;
  /** Seconds, -1 = permanent */
  bantime: number;
  failures: number;
  hostId?: number;
  geo: IpGeo | null;
  safe?: string | null;
}

export interface UnreachableHost {
  hostId: number;
  name: string;
}

export interface BanStats {
  totalBans: number;
  uniqueIps: number;
  topIps: Array<{ ip: string; count: number; geo: IpGeo | null }>;
  countries: Array<{ country: string; bans: number; ips: number }>;
  places: Array<{ lat: number; lon: number; city: string | null; country: string | null; bans: number; ips: number }>;
  orgs: Array<{ org: string; bans: number; ips: number }>;
  topJails: Array<{ jail: string; bans: number; failures: number }>;
  slots: Array<{ at: number; jail: string; bans: number }>;
  firstBanAt: number | null;
}

export interface ThreatRow {
  ip: string;
  bans: number;
  jails: string[];
  firstBanAt: string;
  lastBanAt: string;
  geo: IpGeo | null;
  hostIds?: number[];
}

export interface JailRow {
  name: string;
  currentlyFailed: number;
  totalFailed: number;
  currentlyBanned: number;
  totalBanned: number;
  bannedIps: string[];
  running: boolean;
  hostId?: number;
  config: { bantime: number | null; findtime: number | null; maxretry: number | null; enabled: boolean } | null;
}

export interface HostRow {
  id: number;
  name: string;
  mode: 'external' | 'embedded' | 'agent';
  primary: boolean;
  status: { reachable: boolean; version: string | null; error: string | null };
  agent: { online: boolean; version: string | null; lastSeenAt: string | null } | null;
}

export interface FirewallIssue {
  severity: 'critical' | 'warning';
  kind: string;
  jail: string | null;
  target: string | null;
  ip: string | null;
  fix: string | null;
}

export interface FirewallAudit {
  readable: { iptables: boolean; ipset: boolean; nftables: boolean };
  jails: Array<{ jail: string; banned: number; actions: Array<{ action: string; kind: string; target: string | null }> }>;
  issues: FirewallIssue[];
}

export interface FirewallSet {
  id: string;
  source: 'ipset' | 'nft';
  name: string;
  table: string | null;
  type: string;
  family: 'ipv4' | 'ipv6' | null;
  entries: number;
  chains: string[];
  hooked: boolean;
  allows: boolean;
  owner: { kind: string; label: string | null };
}

export interface BlocklistRow {
  id: number;
  name: string;
  kind: string;
  enabled: boolean;
  direction: string;
  set: string;
  loadedAt: string | null;
  entries: number;
  entries6: number;
  lastError: string | null;
}

export interface LogLine {
  time: number;
  logger: string;
  level: string;
  message: string;
  jail: string | null;
  ip: string | null;
  event: 'found' | 'ban' | 'unban' | 'restore' | 'already' | null;
}

export interface IpSummary {
  ip: string;
  history: LocatedBan[];
  active: LocatedBan[];
  blocklists: Array<{ hostId: number; result: { lists?: Array<{ id: number; name: string; kind: string }>; entries?: unknown[] } }>;
}
