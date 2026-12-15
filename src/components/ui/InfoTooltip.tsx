/**
 * InfoTooltip: rich hover tooltip (title + text or ReactNode body), rendered in a portal.
 * Moved from the removed Fail2ban page helpers in v0.18.17. TT builds structured bodies.
 */
import React, { useState, useRef, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle, XCircle, AlertTriangle } from 'lucide-react';

// Usage: <InfoTooltip title="Bantime" body="Durée du ban" color="cyan"> ... </InfoTooltip>

export type InfoTtColor = 'blue' | 'red' | 'orange' | 'purple' | 'green' | 'cyan' | 'muted';

const TT_ACCENT: Record<InfoTtColor, string> = {
    blue: '#58a6ff', red: '#e86a65', orange: '#e3b341',
    purple: '#bc8cff', green: '#3fb950', cyan: '#39c5cf', muted: '#8b949e',
};
const TT_BORDER: Record<InfoTtColor, string> = {
    blue: '#58a6ff', red: '#e86a65', orange: '#e3b341',
    purple: '#bc8cff', green: '#3fb950', cyan: '#39c5cf', muted: '#30363d',
};

interface InfoTooltipProps {
    title: string;
    body?: string;
    /** Rich ReactNode body: overrides body string when provided */
    bodyNode?: React.ReactNode;
    color?: InfoTtColor;
    children: React.ReactNode;
    /** Use a div wrapper instead of span: needed when children are block-level */
    block?: boolean;
    /** Force placement. Default: auto (below if trigger is in top half of viewport) */
    placement?: 'top' | 'bottom';
    /** Override min-width of the tooltip box (default 220) */
    width?: number;
}

export const InfoTooltip: React.FC<InfoTooltipProps> = ({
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
                {/* Arrow: points toward trigger */}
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

// ── TT: tooltip body builder helpers ─────────────────────────────────────────
// Use with InfoTooltip bodyNode prop to build structured tooltip content.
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
