import React, { useEffect, useState } from 'react';
import { api } from '../../api/client';

/** Hash string → stable hue (0–359) */
function domainHue(domain: string): number {
    let h = 0;
    for (let i = 0; i < domain.length; i++) h = (h * 31 + domain.charCodeAt(i)) >>> 0;
    return h % 360;
}

/** Letter avatar SVG — final fallback when all favicon sources fail */
const LetterAvatar: React.FC<{ domain: string; size: number }> = ({ domain, size }) => {
    const root = domain.replace(/^(www\.|m\.)/, '').split('.')[0] ?? '?';
    const letter = root[0]?.toUpperCase() ?? '?';
    const hue = domainHue(domain);
    const bg  = `hsl(${hue},45%,28%)`;
    const fg  = `hsl(${hue},70%,80%)`;
    const r   = Math.round(size * 0.18);
    return (
        <svg width={size} height={size} viewBox="0 0 14 14" style={{ flexShrink: 0, verticalAlign: 'middle', display: 'inline-block' }}>
            <rect width="14" height="14" rx={r} fill={bg} />
            <text x="7" y="10.5" textAnchor="middle" fontSize="8" fontWeight="700"
                fontFamily="system-ui,sans-serif" fill={fg}>{letter}</text>
        </svg>
    );
};

/** Shared across every DomainInitial: one request per domain per page load. */
const faviconCache = new Map<string, Promise<string | null>>();

function loadFavicon(domain: string): Promise<string | null> {
    const key = domain.toLowerCase();
    let p = faviconCache.get(key);
    if (!p) {
        p = api.get<{ ok: boolean; dataUri?: string | null }>(`/api/favicon/${encodeURIComponent(key)}`)
            .then(res => (res.success && res.result?.ok && res.result.dataUri) || null)
            .catch(() => null);
        faviconCache.set(key, p);
    }
    return p;
}

/**
 * Domain favicon, fetched by the LogviewR server from the site itself
 * (works for LAN-only domains, no third-party service), letter avatar otherwise.
 */
export const DomainInitial: React.FC<{ domain: string; size?: number }> = ({ domain, size = 14 }) => {
    const [src, setSrc] = useState<string | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let cancelled = false;
        setSrc(null);
        setFailed(false);
        void loadFavicon(domain).then(uri => { if (!cancelled) setSrc(uri); });
        return () => { cancelled = true; };
    }, [domain]);

    if (!src || failed) return <LetterAvatar domain={domain} size={size} />;

    return (
        <img
            src={src}
            width={size} height={size}
            style={{ borderRadius: 2, flexShrink: 0, display: 'inline-block', verticalAlign: 'middle' }}
            title={domain} alt=""
            onError={() => setFailed(true)}
        />
    );
};
