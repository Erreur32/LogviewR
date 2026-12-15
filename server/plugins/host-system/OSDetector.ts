/**
 * OS Detection Utility
 * 
 * Detects the operating system type and version to adapt log parsing patterns
 * Supports: Debian, Ubuntu, Mint, CentOS, RHEL, Fedora, Arch, etc.
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';

export type OSType = 'debian' | 'ubuntu' | 'mint' | 'centos' | 'rhel' | 'fedora' | 'arch' | 'suse' | 'unknown';
export type LogFormat = 'syslog' | 'systemd' | 'rsyslog' | 'syslog-ng';

export interface OSInfo {
    type: OSType;
    version?: string;
    logFormat: LogFormat;
    usesISO8601: boolean; // Whether logs use ISO 8601 format (systemd/journald)
}

let cachedOSInfo: OSInfo | null = null;

/**
 * Detect OS type from /etc/os-release
 */
export async function detectOS(): Promise<OSInfo> {
    if (cachedOSInfo) {
        return cachedOSInfo;
    }

    const defaultInfo: OSInfo = {
        type: 'unknown',
        logFormat: 'syslog',
        usesISO8601: false
    };

    try {
        // Try /etc/os-release first (systemd-based systems)
        const osReleasePath = '/etc/os-release';
        const hostOsReleasePath = process.env.HOST_ROOT_PATH 
            ? path.join(process.env.HOST_ROOT_PATH, 'etc', 'os-release')
            : null;

        let osReleaseContent: string | null = null;

        // Try host path first (Docker), then standard path
        for (const tryPath of [hostOsReleasePath, osReleasePath].filter(Boolean)) {
            try {
                osReleaseContent = await fs.readFile(tryPath!, 'utf-8');
                break;
            } catch {
                // Continue to next path
            }
        }

        if (!osReleaseContent) {
            // Fallback: check if systemd is present (indicates systemd-based logging)
            try {
                const systemdPath = process.env.HOST_ROOT_PATH
                    ? path.join(process.env.HOST_ROOT_PATH, 'usr', 'bin', 'systemd')
                    : '/usr/bin/systemd';
                await fs.access(systemdPath);
                return {
                    type: 'unknown',
                    logFormat: 'systemd',
                    usesISO8601: true
                };
            } catch {
                return defaultInfo;
            }
        }

        // Parse /etc/os-release
        const osInfo: Partial<OSInfo> = {
            logFormat: 'syslog',
            usesISO8601: false
        };

        const lines = osReleaseContent.split('\n');
        let idValue: string | null = null;
        let idLikeValue: string | null = null;
        
        // First pass: collect ID and ID_LIKE values
        for (const line of lines) {
            if (line.startsWith('ID=')) {
                idValue = line.split('=')[1]?.replaceAll(/^"|"$/g, '').toLowerCase().trim();
            } else if (line.startsWith('ID_LIKE=')) {
                idLikeValue = line.split('=')[1]?.replaceAll(/^"|"$/g, '').toLowerCase().trim();
            } else if (line.startsWith('VERSION_ID=')) {
                osInfo.version = line.split('=')[1]?.replaceAll(/^"|"$/g, '');
            }
        }
        
        // Helper function to check if ID_LIKE contains a specific value
        // ID_LIKE can contain multiple values separated by spaces: "ubuntu debian"
        const idLikeContains = (value: string): boolean => {
            if (!idLikeValue) return false;
            // Split by spaces and check each part
            const parts = idLikeValue.split(/\s+/);
            return parts.some(part => part === value || part.includes(value));
        };
        
        // Determine OS type from ID or ID_LIKE
        // IMPORTANT: Check Mint BEFORE Ubuntu because Mint has ID_LIKE=ubuntu
        if (idValue === 'linuxmint' || idValue === 'mint' || idLikeContains('linuxmint') || idLikeContains('mint')) {
            // Linux Mint detection
            // Mint can have: ID=linuxmint, ID_LIKE="ubuntu debian"
            osInfo.type = 'mint';
            osInfo.logFormat = 'systemd';
            osInfo.usesISO8601 = true;
        } else if (idValue === 'ubuntu' || (idLikeContains('ubuntu') && !idLikeContains('mint') && !idLikeContains('linuxmint'))) {
            // Ubuntu detection (but not Mint)
            osInfo.type = 'ubuntu';
            osInfo.logFormat = 'systemd';
            osInfo.usesISO8601 = true;
        } else if (idValue === 'debian' || (idLikeContains('debian') && !idLikeContains('ubuntu'))) {
            // Debian detection (but not Ubuntu-based)
            osInfo.type = 'debian';
            osInfo.logFormat = 'systemd'; // Debian 12+ uses systemd
            osInfo.usesISO8601 = true;
        } else if (idValue === 'centos' || idValue === 'rhel' || idValue === 'rocky' || idValue === 'almalinux' || 
                      idLikeContains('centos') || idLikeContains('rhel')) {
            osInfo.type = idValue === 'rhel' ? 'rhel' : 'centos';
            osInfo.logFormat = 'systemd';
            osInfo.usesISO8601 = true;
        } else if (idValue === 'fedora' || idLikeContains('fedora')) {
            osInfo.type = 'fedora';
            osInfo.logFormat = 'systemd';
            osInfo.usesISO8601 = true;
        } else if (idValue === 'arch' || idValue === 'archlinux' || idLikeContains('arch')) {
            osInfo.type = 'arch';
            osInfo.logFormat = 'systemd';
            osInfo.usesISO8601 = true;
        } else if (idValue === 'opensuse' || idValue === 'sles' || idLikeContains('suse') || idLikeContains('sles')) {
            osInfo.type = 'suse';
            osInfo.logFormat = 'systemd';
            osInfo.usesISO8601 = true;
        }

        // If systemd is detected, use ISO 8601 format
        if (osInfo.logFormat === 'systemd' || osInfo.usesISO8601) {
            osInfo.usesISO8601 = true;
        }

        cachedOSInfo = {
            type: osInfo.type || 'unknown',
            version: osInfo.version,
            logFormat: osInfo.logFormat || 'syslog',
            usesISO8601: osInfo.usesISO8601 || false
        };

        return cachedOSInfo;
    } catch (error) {
        console.warn('[OSDetector] Failed to detect OS:', error);
        return defaultInfo;
    }
}

/**
 * Get log format pattern preference based on OS
 */
export function getPreferredLogFormat(): LogFormat {
    // Default to systemd if cached info indicates it
    if (cachedOSInfo?.logFormat === 'systemd') {
        return 'systemd';
    }
    return 'syslog';
}

/**
 * Check if OS uses ISO 8601 timestamps
 */
export function usesISO8601(): boolean {
    return cachedOSInfo?.usesISO8601 || false;
}

type DefaultLogFile = { path: string; type: string; enabled: boolean };

/** Debian family: rsyslog files (absent when only journald runs, e.g. Debian 12+ minimal) + package logs */
const DEBIAN_LOG_FILES: DefaultLogFile[] = [
    { path: '/var/log/syslog', type: 'syslog', enabled: true },
    { path: '/var/log/auth.log', type: 'auth', enabled: true },
    { path: '/var/log/kern.log', type: 'kern', enabled: false },
    { path: '/var/log/daemon.log', type: 'daemon', enabled: false },
    { path: '/var/log/mail.log', type: 'mail', enabled: false },
    { path: '/var/log/mail.err', type: 'mail', enabled: false },
    { path: '/var/log/dpkg.log', type: 'packages', enabled: false },
    { path: '/var/log/apt/history.log', type: 'packages', enabled: false },
    { path: '/var/log/apt/term.log', type: 'packages', enabled: false },
    { path: '/var/log/unattended-upgrades/unattended-upgrades.log', type: 'packages', enabled: false },
    { path: '/var/log/alternatives.log', type: 'packages', enabled: false },
    { path: '/var/log/ufw.log', type: 'syslog', enabled: false },
    { path: '/var/log/fail2ban.log', type: 'fail2ban', enabled: false }
];

/** RHEL family (CentOS, Rocky, Alma, Fedora) and openSUSE use /var/log/messages and /var/log/secure */
const RHEL_LOG_FILES: DefaultLogFile[] = [
    { path: '/var/log/messages', type: 'syslog', enabled: true },
    { path: '/var/log/secure', type: 'auth', enabled: true },
    { path: '/var/log/cron', type: 'syslog', enabled: false },
    { path: '/var/log/maillog', type: 'mail', enabled: false },
    { path: '/var/log/boot.log', type: 'syslog', enabled: false },
    { path: '/var/log/dnf.log', type: 'custom', enabled: false },
    { path: '/var/log/fail2ban.log', type: 'fail2ban', enabled: false }
];

/**
 * Most common system log files per OS family, shown as "default files" in the plugin settings.
 * A file listed here may not exist on a given host (journald only, service not installed):
 * the settings grey it out instead of hiding it.
 */
export function getDefaultLogFiles(osType: OSType): DefaultLogFile[] {
    const copy = (files: DefaultLogFile[]) => files.map(f => ({ ...f }));
    switch (osType) {
        case 'mint':
            return [...copy(DEBIAN_LOG_FILES), { path: '/var/log/mintupdate.log', type: 'custom', enabled: false }];

        case 'debian':
        case 'ubuntu':
            return copy(DEBIAN_LOG_FILES);

        case 'centos':
        case 'rhel':
        case 'fedora':
            return copy(RHEL_LOG_FILES);

        case 'arch':
            return [
                { path: '/var/log/messages', type: 'syslog', enabled: true },
                { path: '/var/log/auth.log', type: 'auth', enabled: true },
                { path: '/var/log/kern.log', type: 'kern', enabled: false },
                { path: '/var/log/daemon.log', type: 'daemon', enabled: false },
                { path: '/var/log/pacman.log', type: 'custom', enabled: false },
                { path: '/var/log/fail2ban.log', type: 'fail2ban', enabled: false }
            ];

        case 'suse':
            return [
                { path: '/var/log/messages', type: 'syslog', enabled: true },
                { path: '/var/log/secure', type: 'auth', enabled: true },
                { path: '/var/log/mail', type: 'mail', enabled: false },
                { path: '/var/log/zypper.log', type: 'custom', enabled: false },
                { path: '/var/log/fail2ban.log', type: 'fail2ban', enabled: false }
            ];

        default:
            // Unknown OS: both naming schemes, the settings grey out the missing ones
            return [
                ...copy(DEBIAN_LOG_FILES.slice(0, 2)),
                { path: '/var/log/messages', type: 'syslog', enabled: true },
                { path: '/var/log/secure', type: 'auth', enabled: false },
                ...copy(DEBIAN_LOG_FILES.slice(2)),
                { path: '/var/log/maillog', type: 'mail', enabled: false }
            ];
    }
}

/**
 * Get default file patterns based on OS type
 */
export function getDefaultFilePatterns(osType: OSType): string[] {
    switch (osType) {
        case 'mint':
            // Linux Mint specific patterns including mintupdate.log
            return [
                'syslog*',
                'messages*',
                'auth.log*',
                'kern.log*',
                'daemon.log*',
                'mail.log*',
                'mail.err*',
                'mintupdate.log*',
                '*.log'
            ];
        
        case 'debian':
        case 'ubuntu':
            return [
                'syslog*',
                'messages*',
                'auth.log*',
                'kern.log*',
                'daemon.log*',
                'mail.log*',
                'mail.err*',
                '*.log'
            ];
        
        case 'centos':
        case 'rhel':
        case 'fedora':
            return [
                'messages*',
                'secure*',
                'cron*',
                'maillog*',
                'boot.log*',
                '*.log'
            ];
        
        case 'arch':
            return [
                'messages*',
                'auth.log*',
                'kern.log*',
                'daemon.log*',
                '*.log'
            ];
        
        case 'suse':
            return [
                'messages*',
                'secure*',
                'mail*',
                '*.log'
            ];
        
        default:
            // Default patterns (most common)
            return [
                'syslog*',
                'messages*',
                'auth.log*',
                'secure*',
                'kern.log*',
                'daemon.log*',
                'mail.log*',
                'maillog*',
                'mail.err*',
                'cron*',
                '*.log'
            ];
    }
}
