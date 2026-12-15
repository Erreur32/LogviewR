import React, { useState, useRef, useEffect, useLayoutEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle, XCircle, AlertTriangle, Settings } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { useUserAuthStore } from '../../stores/userAuthStore';

// ── Formatters ────────────────────────────────────────────────────────────────

export const fmtTs = (ts: number) => {
    const d = new Date(ts * 1000);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

export const fmtSecs = (s: number, t: TFunction): string => {
    if (s < 0) return t('fail2ban.helpers.permanent');
    if (s >= 86400) return t('fail2ban.helpers.days', { n: Math.floor(s / 86400) });
    if (s >= 3600)  return t('fail2ban.helpers.hours', { n: Math.floor(s / 3600) });
    return t('fail2ban.helpers.minutes', { n: Math.floor(s / 60) });
};

/** Strips a filter/action file's ".conf" or ".local" extension to get its base name. */
export const stripConfExt = (name: string): string => name.replace(/\.(conf|local)$/, '');

/** Shared ACCEPT/DROP-REJECT/LOG/other color mapping for iptables/nftables targets (case-insensitive). */
export function iptTargetColor(target: string): string {
    const t = target.toUpperCase();
    if (t === 'ACCEPT') return '#3fb950';
    if (t === 'DROP' || t === 'REJECT') return '#e86a65';
    if (t === 'LOG') return '#e3b341';
    return '#bc8cff';
}

/** Background rgba matching iptTargetColor's cases, for badge fills. */
export function iptTargetBg(target: string): string {
    const t = target.toUpperCase();
    if (t === 'ACCEPT') return 'rgba(63,185,80,.12)';
    if (t === 'DROP' || t === 'REJECT') return 'rgba(232,106,101,.12)';
    if (t === 'LOG') return 'rgba(227,179,65,.12)';
    return 'rgba(188,140,255,.1)';
}

/** iptables chain-policy color: DROP/REJECT=red, ACCEPT=green, else (e.g. QUEUE)=orange. */
export function iptPolicyColor(policy: string): string {
    const p = policy.toUpperCase();
    if (p === 'DROP' || p === 'REJECT') return '#e86a65';
    if (p === 'ACCEPT') return '#3fb950';
    return '#e3b341';
}

/** Formats the remaining time before a ban expires ("expired" / "12m" / "3h" / "2j" / permanentLabel). */
export function fmtBanExpiry(
    ban: { timeofban: number; bantime: number }, now: number, t: TFunction, permanentLabel = '∞',
): string {
    if (ban.bantime === -1) return permanentLabel;
    const rem = ban.timeofban + ban.bantime - now;
    if (rem <= 0) return t('fail2ban.stats.expired');
    if (rem < 3600) return `${Math.round(rem / 60)}m`;
    if (rem < 86400) return `${Math.round(rem / 3600)}h`;
    return `${Math.round(rem / 86400)}j`;
}

/** "Copied!" flag that auto-resets after `ms`, clearing its timer on unmount/re-flash. */
export function useCopiedFlash(ms: number): [boolean, () => void] {
    const [copied, setCopied] = useState(false);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); }, []);
    const flash = useCallback(() => {
        setCopied(true);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setCopied(false), ms);
    }, [ms]);
    return [copied, flash];
}

// ── Shared card styles (PHP-style dark theme) ────────────────────────────────

export const card: React.CSSProperties = {
    background: '#161b22', border: '1px solid #30363d', borderRadius: 8, overflow: 'hidden',
};
export const cardH: React.CSSProperties = {
    background: '#21262d', padding: '.65rem 1rem', borderBottom: '1px solid #30363d',
    display: 'flex', alignItems: 'center', gap: '.5rem',
};
export const cardB: React.CSSProperties = { padding: '1rem' };

// ── Period selector config ────────────────────────────────────────────────────

export const PERIODS = [
    { labelKey: 'fail2ban.periods.last24h',  days: 1,   titleKey: 'fail2ban.periods.bans24h' },
    { labelKey: 'fail2ban.periods.last7d',   days: 7,   titleKey: 'fail2ban.periods.bans7d' },
    { labelKey: 'fail2ban.periods.last30d',  days: 30,  titleKey: 'fail2ban.periods.last30d' },
    { labelKey: 'fail2ban.periods.last6m',   days: 180, titleKey: 'fail2ban.periods.last6m' },
    { labelKey: 'fail2ban.periods.last1y',   days: 365, titleKey: 'fail2ban.periods.last1y' },
    { labelKey: 'fail2ban.periods.allShort', days: -1,  titleKey: 'fail2ban.periods.all' },
] as const;

export type PeriodDays = (typeof PERIODS)[number]['days'];

export const fmtPeriodLabel = (days: number, t: TFunction): string => {
    const p = PERIODS.find(x => x.days === days);
    return p ? t(p.labelKey) : t('fail2ban.periods.daysShort', { n: days });
};

// ── Badge component (replicates PHP jbadge classes) ──────────────────────────

type BadgeColor = 'green' | 'blue' | 'orange' | 'red' | 'purple' | 'muted';

const BADGE_STYLES: Record<BadgeColor, React.CSSProperties> = {
    green:  { background: 'rgba(63,185,80,.1)',    color: '#3fb950', border: '1px solid rgba(63,185,80,.25)'    },
    blue:   { background: 'rgba(88,166,255,.1)',   color: '#58a6ff', border: '1px solid rgba(88,166,255,.25)'   },
    orange: { background: 'rgba(227,179,65,.1)',   color: '#e3b341', border: '1px solid rgba(227,179,65,.25)'   },
    red:    { background: 'rgba(232,106,101,.08)', color: '#e86a65', border: '1px solid rgba(232,106,101,.2)'   },
    purple: { background: 'rgba(188,140,255,.1)',  color: '#bc8cff', border: '1px solid rgba(188,140,255,.25)'  },
    muted:  { background: 'rgba(255,255,255,.04)', color: '#8b949e', border: '1px solid rgba(255,255,255,.08)',
              fontSize: '.66rem', maxWidth: 300, overflow: 'hidden', textOverflow: 'ellipsis' },
};

export const Badge: React.FC<{ color: BadgeColor; children: React.ReactNode }> = ({ color, children }) => (
    <span style={{
        ...BADGE_STYLES[color],
        display: 'inline-flex', alignItems: 'center', gap: '.25rem',
        padding: '.18rem .5rem', borderRadius: 4,
        fontSize: '.75rem', fontWeight: 500, lineHeight: 1.4, flexShrink: 0,
    }}>
        {children}
    </span>
);

// ── Status dot (like PHP jd-dot) ─────────────────────────────────────────────

export const StatusDot: React.FC<{ banned: number; failed: number }> = ({ banned, failed }) => {
    const { t } = useTranslation();
    let color = '#3fb950';
    let title = 'OK';
    if (banned > 0) { color = '#e86a65'; title = t('fail2ban.status.bansActive'); }
    else if (failed > 0) { color = '#e3b341'; title = t('fail2ban.status.failuresCurrent'); }
    return (
        <span title={title} style={{
            display: 'inline-block', width: 8, height: 8, borderRadius: '50%',
            background: color, flexShrink: 0, boxShadow: `0 0 4px ${color}88`,
        }} />
    );
};

// ── Jail config gear button (opens JailConfigModal) ──────────────────────────

// Admins only: the jail settings (read and write) are admin routes
export const JailConfigGearButton: React.FC<{ title: string; onClick: () => void }> = ({ title, onClick }) => {
    const isAdmin = useUserAuthStore(s => s.user?.role === 'admin');
    if (!isAdmin) return null;
    return (
    <button
        onClick={e => { e.stopPropagation(); onClick(); }}
        title={title}
        style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '.1rem', display: 'inline-flex', alignItems: 'center', color: '#8b949e', borderRadius: 3, lineHeight: 0 }}
        onMouseEnter={e => (e.currentTarget as HTMLElement).style.color = '#58a6ff'}
        onMouseLeave={e => (e.currentTarget as HTMLElement).style.color = '#8b949e'}>
        <Settings style={{ width: 12, height: 12 }} />
    </button>
    );
};

// ── F2bTooltip — PHP jd-tt style tooltip ─────────────────────────────────────
// Replicates .jd-tt-root / .jd-tt-box / .jd-tt--{color} from Fail2ban-web CSS.
// Usage: <F2bTooltip title="Bantime" body="Durée du ban" color="cyan"> ... </F2bTooltip>

export type F2bTtColor = 'blue' | 'red' | 'orange' | 'purple' | 'green' | 'cyan' | 'muted';

const TT_ACCENT: Record<F2bTtColor, string> = {
    blue: '#58a6ff', red: '#e86a65', orange: '#e3b341',
    purple: '#bc8cff', green: '#3fb950', cyan: '#39c5cf', muted: '#8b949e',
};
const TT_BORDER: Record<F2bTtColor, string> = {
    blue: '#58a6ff', red: '#e86a65', orange: '#e3b341',
    purple: '#bc8cff', green: '#3fb950', cyan: '#39c5cf', muted: '#30363d',
};

interface F2bTooltipProps {
    title: string;
    body?: string;
    /** Rich ReactNode body — overrides body string when provided */
    bodyNode?: React.ReactNode;
    color?: F2bTtColor;
    children: React.ReactNode;
    /** Use a div wrapper instead of span — needed when children are block-level */
    block?: boolean;
    /** Force placement. Default: auto (below if trigger is in top half of viewport) */
    placement?: 'top' | 'bottom';
    /** Override min-width of the tooltip box (default 220) */
    width?: number;
}

export const F2bTooltip: React.FC<F2bTooltipProps> = ({
    title, body, bodyNode, color = 'blue', children, block = false, placement, width,
}) => {
    const [visible, setVisible] = useState(false);
    const [pos, setPos] = useState({ left: 0, top: 0 });
    const [below, setBelow] = useState(false);
    const [ready, setReady] = useState(false);
    const triggerRef = useRef<HTMLDivElement | HTMLSpanElement>(null);
    const boxRef = useRef<HTMLDivElement>(null);

    const accent = TT_ACCENT[color];
    const border = TT_BORDER[color];
    const bgTitle = '#0d1117';   // --bg1 (PHP: .stats-tt-title background)
    const bgBody  = '#161b22';   // --bg2 (PHP: .stats-tt-body background)

    useLayoutEffect(() => {
        if (!visible || !triggerRef.current || !boxRef.current) return;
        const tr = triggerRef.current.getBoundingClientRect();
        const br = boxRef.current.getBoundingClientRect();
        const margin = 10;
        let left = tr.left + tr.width / 2;
        // Auto placement: below if trigger is in top 40% of viewport or forced
        const autoBelow = placement === 'bottom' || (placement !== 'top' && tr.top < window.innerHeight * 0.4);
        setBelow(autoBelow);
        const top = autoBelow ? tr.bottom + 6 : tr.top - 6;
        // Clamp horizontally so tooltip stays in viewport
        left = Math.max(margin + br.width / 2, Math.min(left, window.innerWidth - br.width / 2 - margin));
        setPos({ left, top });
        setReady(true);
    }, [visible, placement]);

    const show = () => { setReady(false); setVisible(true); };
    const hide = () => { setVisible(false); setReady(false); };

    const Wrapper = block ? 'div' : 'span';

    const tooltip = visible && createPortal(
        <div
            ref={boxRef}
            style={{
                position: 'fixed',
                left: pos.left,
                top: pos.top,
                transform: below ? 'translate(-50%, 0)' : 'translate(-50%, -100%) translateY(-4px)',
                zIndex: 10002,
                pointerEvents: 'none',
                opacity: ready ? 1 : 0,
                transition: 'opacity .15s ease',
                visibility: ready ? 'visible' : 'hidden',
            }}
        >
            {/* Box */}
            <div style={{
                position: 'relative',
                background: bgBody,
                borderTop: `1px solid ${border}`,
                borderRight: `1px solid ${border}`,
                borderBottom: `1px solid ${border}`,
                borderLeft: `4px solid ${border}`,
                borderRadius: 8,
                minWidth: width ?? 220,
                maxWidth: width ?? 480,
                width: width,
                boxShadow: '0 10px 36px rgba(0,0,0,.65), 0 2px 8px rgba(0,0,0,.35)',
                fontSize: '.82rem',
                lineHeight: 1.5,
                overflow: 'hidden',
            }}>
                {title && (
                    <span style={{
                        display: 'block',
                        fontWeight: 700,
                        fontSize: '.88rem',
                        color: accent,
                        padding: '.4rem .85rem .3rem',
                        borderBottom: '1px solid rgba(255,255,255,.06)',
                        background: bgTitle,
                    }}>
                        {title}
                    </span>
                )}
                <span style={{
                    display: 'block',
                    color: '#e6edf3',
                    fontSize: '.8rem',
                    lineHeight: 1.5,
                    padding: '.35rem .85rem .5rem',
                    whiteSpace: 'pre-wrap',
                }}>
                    {bodyNode ?? body}
                </span>
                {/* Arrow — points toward trigger */}
                <div style={{
                    position: 'absolute',
                    left: '50%',
                    transform: 'translateX(-50%)',
                    width: 0, height: 0,
                    borderLeftWidth: 7, borderLeftStyle: 'solid', borderLeftColor: 'transparent',
                    borderRightWidth: 7, borderRightStyle: 'solid', borderRightColor: 'transparent',
                    ...(below
                        ? { top: -7, borderBottomWidth: 7, borderBottomStyle: 'solid', borderBottomColor: bgTitle }
                        : { bottom: -7, borderTopWidth: 7, borderTopStyle: 'solid', borderTopColor: bgBody }),
                }} />
            </div>
        </div>,
        document.body,
    );

    return (
        <>
            <Wrapper
                ref={triggerRef as React.RefObject<HTMLDivElement>}
                onMouseEnter={show}
                onMouseLeave={hide}
                style={{ display: block ? 'block' : 'inline-flex' } as React.CSSProperties}
            >
                {children}
            </Wrapper>
            {tooltip}
        </>
    );
};

// ── TT — tooltip body builder helpers ─────────────────────────────────────────
// Use with F2bTooltip bodyNode prop to build structured tooltip content.
const _C = { text: '#e6edf3', muted: '#8b949e', green: '#3fb950', red: '#e86a65', orange: '#e3b341', cyan: '#39c5cf' };
export const TT = {
    section: (label: string, color = _C.muted) => (
        <div key={label} style={{ fontSize: '.67rem', fontWeight: 700, color, textTransform: 'uppercase' as const, letterSpacing: '.06em', marginBottom: '.2rem', marginTop: '.15rem' }}>{label}</div>
    ),
    row: (icon: React.ReactNode, text: string, color = _C.text) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: '.4rem', padding: '.1rem 0', color, fontSize: '.79rem' }}>{icon}<span>{text}</span></div>
    ),
    ok:   (text: string) => TT.row(<CheckCircle   style={{ width: 11, height: 11, color: _C.green,  flexShrink: 0 }} />, text),
    warn: (text: string) => TT.row(<AlertTriangle style={{ width: 11, height: 11, color: _C.orange, flexShrink: 0 }} />, text),
    err:  (text: string) => TT.row(<XCircle       style={{ width: 11, height: 11, color: _C.red,    flexShrink: 0 }} />, text),
    info: (text: string) => TT.row(<span style={{ width: 11, height: 11, display: 'inline-block', flexShrink: 0 }} />, text, _C.muted),
    sep:  ()             => <div style={{ height: 1, background: 'rgba(255,255,255,.07)', margin: '.3rem 0' }} />,
};
