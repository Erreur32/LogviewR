/**
 * TabMap — Carte Leaflet des IPs bannies avec clustering et géolocalisation progressive.
 * Leaflet + MarkerCluster chargés localement (npm packages).
 */
import React, { useEffect, useRef, useState, useCallback } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';

// Fix Leaflet default marker icons broken by Vite's asset hashing
import iconUrl        from 'leaflet/dist/images/marker-icon.png';
import iconRetinaUrl  from 'leaflet/dist/images/marker-icon-2x.png';
import shadowUrl      from 'leaflet/dist/images/marker-shadow.png';
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({ iconUrl, iconRetinaUrl, shadowUrl });
import { useTranslation } from 'react-i18next';
import { api } from '../../api/client';
import { usePolling } from '../../hooks/usePolling';
import { card, cardH, F2bTooltip } from './helpers';
import { Map as MapIcon, SlidersHorizontal, Zap, RotateCcw } from 'lucide-react';
import { FlagImg } from '../../components/ui/FlagImg';
import { useNotificationStore } from '../../stores/notificationStore';

// ── Types ─────────────────────────────────────────────────────────────────────
interface GeoData { lat: number; lng: number; country: string; countryCode: string; region: string; city: string; org: string }
interface MapPoint { ip: string; jails: string[]; cached: GeoData | null }
interface LiveEvent { ip: string; jail: string; timeofban: number; failures: number; geo: { lat: number; lng: number; country: string; countryCode: string; city: string; org: string } }

// ── Helpers ───────────────────────────────────────────────────────────────────

const FLAG_BASE = '/icons/country';

/** Short "time ago" label (12s / 5m / 2h) for live-event rows. */
function fmtAgoShort(ago: number): string {
    if (ago < 60) return `${ago}s`;
    if (ago < 3600) return `${Math.floor(ago / 60)}m`;
    return `${Math.floor(ago / 3600)}h`;
}

/** Flag img element — local SVG, built via DOM (safe to use with untrusted country codes) */
function flagImgEl(code: string): HTMLImageElement {
    const c = (code || '').toLowerCase().replaceAll(/[^a-z]/g, '');
    const fallback = `${FLAG_BASE}/xx.svg`;
    const img = document.createElement('img');
    img.src = c.length === 2 ? `${FLAG_BASE}/${c}.svg` : fallback;
    img.width = 20;
    img.height = 15;
    img.style.cssText = 'vertical-align:middle;border-radius:2px;margin-right:.3rem';
    img.alt = c.toUpperCase();
    img.onerror = () => { img.src = fallback; };
    return img;
}


/** HSL heat colour — same algorithm as PHP reference */
function heatColor(n: number, min: number, max: number): string {
    const t = max <= min ? 1 : Math.max(0, Math.min(1, (n - min) / (max - min)));
    const hue   = 14 + t * 12;
    const sat   = Math.round(36 + t * 56);
    const light = Math.round(76 - t * 42);
    return `hsl(${hue.toFixed(1)},${sat}%,${light}%)`;
}

/** Merge new live events into existing list, deduplicating by ip+timestamp. */
function mergeLiveEvents(prev: LiveEvent[], incoming: LiveEvent[]): LiveEvent[] {
    const existing = new Set(prev.map(e => `${e.ip}-${e.timeofban}`));
    const fresh = incoming.filter(e => !existing.has(`${e.ip}-${e.timeofban}`));
    return [...fresh, ...prev].slice(0, 50);
}

// ── Component ─────────────────────────────────────────────────────────────────

interface TabMapProps {
    onGoToTracker?: (ip: string) => void;
    onIpClick?:     (ip: string) => void;
    refreshKey?:    number;   // increment to trigger a map data refresh
}

export const TabMap: React.FC<TabMapProps> = ({ onGoToTracker, onIpClick, refreshKey }) => {
    const { t } = useTranslation();
    const mapContainerRef  = useRef<HTMLDivElement>(null);
    const mapRef           = useRef<L.Map | null>(null);
    const clusterRef       = useRef<L.MarkerClusterGroup | null>(null);
    const markerByIp       = useRef<Map<string, any>>(new Map());
    const metaByIp         = useRef<Map<string, { country: string; countryCode: string; region: string; jails: string[] }>>(new Map());
    const onGoToTrackerRef = useRef(onGoToTracker);
    const onIpClickRef     = useRef(onIpClick);
    const pumpActiveRef    = useRef(false);
    onGoToTrackerRef.current = onGoToTracker;
    onIpClickRef.current     = onIpClick;

    const [mapReady, setMapReady]         = useState(false);
    const [points, setPoints]             = useState<MapPoint[]>([]);
    const [loading, setLoading]           = useState(true);
    const [error, setError]               = useState<string | null>(null);
    const [resolved, setResolved]         = useState(0);
    const [asideOpen, setAsideOpen]       = useState(true);
    const [filterCountry, setFilterCountry] = useState('');
    const [filterRegion, setFilterRegion]   = useState('');
    const [countryStats, setCountryStats]   = useState<Record<string, number>>({});
    const [countryCodeMap, setCountryCodeMap] = useState<Record<string, string>>({}); // countryName → ISO code
    const [regionStats, setRegionStats]     = useState<Record<string, number>>({});
    const [resolveDelayMs, setResolveDelayMs] = useState(380);
    const [mapSource, setMapSource]           = useState<'live' | 'history'>('live');

    // ── Live attack mode ──────────────────────────────────────────────────────
    const [liveMode, setLiveMode]             = useState(false);
    const [serverGeo, setServerGeo]           = useState<{ lat: number; lng: number; country: string; city: string } | null>(null);
    const [liveEvents, setLiveEvents]         = useState<LiveEvent[]>([]);
    const liveSinceRef                        = useRef<number>(0);
    const attackLinesRef                      = useRef<any[]>([]);
    const serverMarkerRef                     = useRef<any>(null);

    // ── Inject dark popup CSS once ─────────────────────────────────────────────
    useEffect(() => {
        if (!document.getElementById('f2b-map-popup-style')) {
            const s = document.createElement('style');
            s.id = 'f2b-map-popup-style';
            s.textContent = `
                @keyframes f2b-spin { to { transform: rotate(360deg) translateZ(0); } }
                .f2b-geo-spin { animation: f2b-spin 1.2s linear infinite; transform-origin: 5.5px 5.5px; }
                @keyframes f2b-attack-fly {
                    0%   { stroke-dashoffset: 1000; opacity: 0; }
                    5%   { opacity: 0.9; }
                    50%  { stroke-dashoffset: 0; opacity: 0.8; }
                    100% { stroke-dashoffset: 0; opacity: 0.35; }
                }
                @keyframes f2b-pulse-ring {
                    0%   { transform: scale(1); opacity: 0.8; }
                    100% { transform: scale(2.5); opacity: 0; }
                }
                @keyframes f2b-server-pulse {
                    0%   { box-shadow: 0 0 0 0 rgba(63,185,80,.5); }
                    70%  { box-shadow: 0 0 0 12px rgba(63,185,80,0); }
                    100% { box-shadow: 0 0 0 0 rgba(63,185,80,0); }
                }
                .f2b-map-popup .leaflet-popup-content-wrapper {
                    background: #161b22; border: 1px solid #30363d;
                    border-radius: 8px; box-shadow: 0 4px 24px rgba(0,0,0,.6);
                    color: #e6edf3; padding: 0;
                }
                .f2b-map-popup .leaflet-popup-content { margin: 0; padding: .75rem .85rem; }
                .f2b-map-popup .leaflet-popup-tip { background: #30363d; }
                .f2b-map-popup .leaflet-popup-close-button { color: #8b949e !important; font-size: 16px; top: 6px !important; right: 8px !important; }
                .f2b-map-popup .leaflet-popup-close-button:hover { color: #e6edf3 !important; }
            `;
            document.head.appendChild(s);
        }
        setMapReady(true);
    }, []);

    // ── Fetch map data ─────────────────────────────────────────────────────────
    const fetchMap = useCallback((source: 'live' | 'history') => {
        setLoading(true);
        // Reset map state when switching source
        markerByIp.current.clear();
        metaByIp.current.clear();
        pumpActiveRef.current = false;
        if (clusterRef.current) clusterRef.current.clearLayers();
        setResolved(0);
        setCountryStats({});
        setCountryCodeMap({});
        setRegionStats({});
        setFilterCountry('');
        setFilterRegion('');
        api.get<{ ok: boolean; points: MapPoint[]; resolveDelayMs?: number; error?: string }>(`/api/plugins/fail2ban/map?source=${source}`)
            .then(res => {
                if (res.success && res.result?.ok) {
                    setPoints(res.result.points);
                    if (res.result.resolveDelayMs) setResolveDelayMs(Math.max(120, Math.min(2000, res.result.resolveDelayMs)));
                } else {
                    setError(res.result?.error ?? t('fail2ban.map.loading'));
                }
            })
            .catch(e => setError(String(e)))
            .finally(() => setLoading(false));
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => { fetchMap(mapSource); }, [mapSource]); // eslint-disable-line react-hooks/exhaustive-deps

    // Refresh map data when parent header refreshes (skip initial mount — mapSource effect handles that)
    const refreshKeyRef = useRef(refreshKey);
    useEffect(() => {
        if (refreshKey === refreshKeyRef.current) return; // skip initial
        refreshKeyRef.current = refreshKey;
        fetchMap(mapSource);
    }, [refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

    // ── Build country/region stats from current markers ────────────────────────
    const rebuildStats = useCallback(() => {
        const cStats: Record<string, number> = {};
        const cCodes: Record<string, string> = {}; // countryName → ISO code
        const rStats: Record<string, number> = {};
        for (const [, meta] of metaByIp.current) {
            const c = meta.country || '??';
            cStats[c] = (cStats[c] ?? 0) + 1;
            if (meta.countryCode) cCodes[c] = meta.countryCode;
            if (filterCountry && meta.country === filterCountry) {
                const r = meta.region || '—';
                rStats[r] = (rStats[r] ?? 0) + 1;
            }
        }
        setCountryStats(cStats);
        setCountryCodeMap(cCodes);
        setRegionStats(rStats);
    }, [filterCountry]);

    // ── Apply filter to cluster ────────────────────────────────────────────────
    const applyFilter = useCallback((country: string, region: string) => {
        if (!clusterRef.current) return;
        clusterRef.current.clearLayers();
        for (const [ip, marker] of markerByIp.current) {
            const meta = metaByIp.current.get(ip);
            if (!meta) continue;
            if (country && meta.country !== country) continue;
            if (region && (meta.region || '—') !== region) continue;
            clusterRef.current.addLayer(marker);
        }
    }, []);

    // ── Add a marker for an IP once geo is known ───────────────────────────────
    const addMarker = useCallback((point: MapPoint, geo: GeoData) => {
        if (!mapRef.current || markerByIp.current.has(point.ip)) return;

        const marker = L.marker([geo.lat, geo.lng], { title: point.ip });
        const loc = [geo.city, geo.region, geo.country].filter(Boolean).join(', ') || '—';

        // Safe popup — built via DOM (textContent), not an HTML string with API-sourced data
        // (geo.city/region/country/org and point.jails all come from geo-IP lookups / jail
        // config and must not be trusted as HTML — see XSS fix 2026-09-22).
        const popupDiv = document.createElement('div');
        popupDiv.style.cssText = 'min-width:220px;font-family:system-ui,sans-serif';

        const ipEl = document.createElement('div');
        ipEl.style.cssText = 'font-family:monospace;font-weight:700;color:#e86a65;font-size:.9rem;margin-bottom:.35rem';
        ipEl.textContent = point.ip;
        popupDiv.appendChild(ipEl);

        const locEl = document.createElement('div');
        locEl.style.cssText = 'font-size:.78rem;color:#e6edf3;margin-bottom:.25rem;display:flex;align-items:center;gap:.3rem';
        locEl.appendChild(flagImgEl(geo.countryCode));
        locEl.appendChild(document.createTextNode(loc));
        popupDiv.appendChild(locEl);

        if (geo.org) {
            const orgEl = document.createElement('div');
            orgEl.style.cssText = 'font-size:.72rem;color:#8b949e;margin-bottom:.35rem';
            orgEl.textContent = geo.org;
            popupDiv.appendChild(orgEl);
        }

        const jailsEl = document.createElement('div');
        jailsEl.style.cssText = 'margin-bottom:.5rem';
        for (const j of point.jails) {
            const badge = document.createElement('span');
            badge.style.cssText = 'display:inline-block;padding:.1rem .35rem;border-radius:3px;font-size:.65rem;background:rgba(63,185,80,.15);color:#3fb950;border:1px solid rgba(63,185,80,.25);margin:.1rem';
            badge.textContent = j;
            jailsEl.appendChild(badge);
        }
        popupDiv.appendChild(jailsEl);

        const ipBtn = document.createElement('button');
        ipBtn.className = 'f2b-map-ip-btn';
        ipBtn.setAttribute('data-ip', point.ip);
        ipBtn.style.cssText = 'width:100%;padding:.3rem .5rem;font-size:.75rem;border-radius:4px;background:rgba(232,106,101,.15);border:1px solid rgba(232,106,101,.3);color:#e86a65;cursor:pointer;font-weight:600';
        ipBtn.textContent = t('fail2ban.map.ipDetails'); // was a literal, un-evaluated '{t(...)}' string — fixed alongside the XSS rewrite
        popupDiv.appendChild(ipBtn);

        marker.bindPopup(popupDiv, { maxWidth: 280, className: 'f2b-map-popup' });
        marker.on('popupopen', () => {
            const el = marker.getPopup()?.getElement();
            if (!el) return;
            const ipBtnEl = (el as Element).querySelector('.f2b-map-ip-btn') as HTMLButtonElement | null;
            if (ipBtnEl) ipBtnEl.onclick = () => onIpClickRef.current?.(point.ip);
        });
        metaByIp.current.set(point.ip, { country: geo.country, countryCode: geo.countryCode, region: geo.region, jails: point.jails });
        markerByIp.current.set(point.ip, marker);
    }, [t]);

    // ── Init map (once) ────────────────────────────────────────────────────────
    useEffect(() => {
        if (!mapReady || !mapContainerRef.current || mapRef.current) return;
        try {
            const map = L.map(mapContainerRef.current, { zoomControl: true }).setView([26, 12], 3);
            mapRef.current = map;
            L.tileLayer('https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
                attribution: '© <a href="https://www.esri.com/">Esri</a>, HERE, Garmin, © <a href="https://www.openstreetmap.org/copyright">OSM</a> contributors',
                maxZoom: 18,
            }).addTo(map);
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const MCG = (L as any).markerClusterGroup ?? (window as any).L?.markerClusterGroup;
            if (!MCG) { setError(t('fail2ban.map.clusterError')); return; }
            clusterRef.current = MCG({ chunkedLoading: true, spiderfyOnMaxZoom: true, showCoverageOnHover: false });
            map.addLayer(clusterRef.current);
            requestAnimationFrame(() => { map.invalidateSize({ animate: false }); });
            setTimeout(() => map.invalidateSize({ animate: false }), 400);
            const ro = new ResizeObserver(() => map.invalidateSize({ animate: false }));
            if (mapContainerRef.current) ro.observe(mapContainerRef.current);
            return () => { ro.disconnect(); };
        } catch (e) {
            setError(`${t('fail2ban.map.leafletError')} : ${e instanceof Error ? e.message : String(e)}`);
        }
    }, [mapReady]); // eslint-disable-line react-hooks/exhaustive-deps

    // ── Add cached markers whenever points change (source switch or first load) ─
    useEffect(() => {
        if (!mapRef.current || !clusterRef.current || !points.length || liveMode) return;
        let done = 0;
        for (const p of points) {
            if (p.cached) { addMarker(p, p.cached); done++; }
        }
        setResolved(done);
        applyFilter('', '');
        rebuildStats();
    }, [points, liveMode, addMarker, applyFilter, rebuildStats]);

    // ── Invalidate size when side panel toggles ────────────────────────────────
    useEffect(() => {
        if (!mapRef.current) return;
        setTimeout(() => mapRef.current?.invalidateSize({ animate: false }), 280);
    }, [asideOpen]);

    // ── Progressive geo resolution pump ───────────────────────────────────────
    useEffect(() => {
        if (!mapReady || !mapRef.current || pumpActiveRef.current) return;
        const queue = points.filter(p => !p.cached).map(p => p.ip);
        if (!queue.length) return;
        pumpActiveRef.current = true;
        let idx = 0;

        function pump() {
            if (idx >= queue.length) { pumpActiveRef.current = false; return; }
            const ip = queue[idx++];
            api.get<{ ok: boolean; lat?: number; lng?: number; country?: string; countryCode?: string; region?: string; city?: string; org?: string }>(
                `/api/plugins/fail2ban/map/resolve/${encodeURIComponent(ip)}`
            ).then(res => {
                if (res.success && res.result?.ok && typeof res.result.lat === 'number') {
                    const geo: GeoData = {
                        lat: res.result.lat!, lng: res.result.lng!,
                        country: res.result.country ?? '', countryCode: res.result.countryCode ?? '',
                        region: res.result.region ?? '', city: res.result.city ?? '', org: res.result.org ?? '',
                    };
                    const point = points.find(p => p.ip === ip);
                    if (point) {
                        addMarker(point, geo);
                        setResolved(r => r + 1);
                        applyFilter(filterCountry, filterRegion);
                        rebuildStats();
                    }
                }
            }).finally(() => { setTimeout(pump, resolveDelayMs); });
        }
        pump();
    }, [mapReady, points, resolveDelayMs, addMarker, applyFilter, rebuildStats, filterCountry, filterRegion]);

    // ── Live attack mode ───────────────────────────────────────────────────────

    /** Inject arrowhead <marker> into Leaflet's overlay SVG once */
    const ensureArrowMarker = useCallback(() => {
        if (!mapRef.current) return;
        const overlayPane = mapRef.current.getPanes().overlayPane as HTMLElement;
        const svg = overlayPane.querySelector('svg');
        if (!svg || svg.querySelector('#f2b-arrow')) return;
        const ns = 'http://www.w3.org/2000/svg';
        const defs  = document.createElementNS(ns, 'defs');
        const mkr   = document.createElementNS(ns, 'marker');
        mkr.setAttribute('id', 'f2b-arrow');
        mkr.setAttribute('markerWidth', '6');
        mkr.setAttribute('markerHeight', '6');
        mkr.setAttribute('refX', '5');
        mkr.setAttribute('refY', '3');
        mkr.setAttribute('orient', 'auto');
        mkr.setAttribute('markerUnits', 'strokeWidth');
        const arrowTip = document.createElementNS(ns, 'path');
        arrowTip.setAttribute('d', 'M0,0 L0,6 L6,3 z');
        arrowTip.setAttribute('fill', 'rgba(232,106,101,0.9)');
        mkr.appendChild(arrowTip);
        defs.appendChild(mkr);
        svg.prepend(defs);
    }, []);

    const drawAttackArc = useCallback((srcLat: number, srcLng: number, geo: { country: string; countryCode: string; city: string; org: string }, ip: string, jail: string) => {
        if (!mapRef.current || !serverGeo) return;
        ensureArrowMarker();

        const src = L.latLng(srcLat, srcLng);
        const dst = L.latLng(serverGeo.lat, serverGeo.lng);

        // Polyline — opacity:0 initially, animation takes over
        const line = L.polyline([src, dst], { color: '#e86a65', weight: 2, opacity: 0 } as any);
        line.addTo(mapRef.current);

        // Apply after rAF so the element is in the DOM
        requestAnimationFrame(() => {
            const el = (line as any).getElement() as SVGElement | null;
            if (!el) return;
            el.setAttribute('stroke', '#e86a65');
            el.setAttribute('stroke-width', '2');
            el.setAttribute('stroke-dasharray', '1000');
            el.setAttribute('stroke-dashoffset', '1000');
            el.setAttribute('marker-end', 'url(#f2b-arrow)');
            el.setAttribute('fill', 'none');
            el.style.cssText = 'stroke-dasharray:1000;stroke-dashoffset:1000;animation:f2b-attack-fly 4s ease-out forwards;';
        });

        // Pulsing origin dot (two rings)
        const dotDiv = document.createElement('div');
        dotDiv.style.cssText = 'width:12px;height:12px;border-radius:50%;background:rgba(232,106,101,.85);border:2px solid #e86a65;position:relative;';
        const ring1 = document.createElement('div');
        ring1.style.cssText = 'position:absolute;inset:-5px;border-radius:50%;border:2px solid rgba(232,106,101,.5);animation:f2b-pulse-ring 1.2s ease-out infinite;';
        const ring2 = document.createElement('div');
        ring2.style.cssText = 'position:absolute;inset:-10px;border-radius:50%;border:1px solid rgba(232,106,101,.25);animation:f2b-pulse-ring 1.2s ease-out 0.4s infinite;';
        dotDiv.appendChild(ring1);
        dotDiv.appendChild(ring2);

        const pulseIcon = L.divIcon({ className: '', html: dotDiv.outerHTML, iconSize: [12, 12], iconAnchor: [6, 6] });
        const dot = L.marker(src, { icon: pulseIcon, interactive: true });

        // Safe popup — build via DOM, not via HTML string with user data
        const popupDiv = document.createElement('div');
        const ipEl = document.createElement('div');
        ipEl.style.cssText = 'font-family:monospace;font-size:.75rem;color:#e86a65;font-weight:700;';
        ipEl.textContent = ip;
        const locEl = document.createElement('div');
        locEl.style.cssText = 'font-size:.7rem;color:#8b949e;margin-top:.2rem;';
        locEl.textContent = [geo.city, geo.country].filter(Boolean).join(', ') || '—';
        const jailEl = document.createElement('div');
        jailEl.style.cssText = 'font-size:.68rem;color:#3fb950;margin-top:.15rem;';
        jailEl.textContent = t('fail2ban.map.liveJailLabel', { jail });
        popupDiv.appendChild(ipEl);
        popupDiv.appendChild(locEl);
        popupDiv.appendChild(jailEl);
        dot.bindPopup(popupDiv, { maxWidth: 200, className: 'f2b-map-popup' });
        dot.addTo(mapRef.current);

        attackLinesRef.current.push(line, dot);
        setTimeout(() => { if (mapRef.current) { line.remove(); } attackLinesRef.current = attackLinesRef.current.filter(l => l !== line); }, 10_000);
        setTimeout(() => { if (mapRef.current) { dot.remove(); }  attackLinesRef.current = attackLinesRef.current.filter(l => l !== dot);  }, 15_000);
    }, [serverGeo, ensureArrowMarker, t]);

    const addServerMarker = useCallback((geo: { lat: number; lng: number; country: string; city: string }) => {
        if (!mapRef.current || serverMarkerRef.current) return;
        const html = `<div style="width:16px;height:16px;border-radius:50%;background:#3fb950;border:3px solid #0d1117;animation:f2b-server-pulse 2s ease-out infinite;position:relative;">
            <div style="position:absolute;inset:-4px;border-radius:50%;border:2px solid rgba(63,185,80,.3);"></div>
        </div>`;
        const icon = L.divIcon({ className: '', html, iconSize: [16, 16], iconAnchor: [8, 8] });
        const marker = L.marker([geo.lat, geo.lng], { icon, interactive: true, zIndexOffset: 1000 });
        const popup = document.createElement('div');
        const title = document.createElement('div');
        title.style.cssText = 'font-size:.75rem;color:#3fb950;font-weight:700;';
        title.textContent = t('fail2ban.map.yourServer');
        const loc = document.createElement('div');
        loc.style.cssText = 'font-size:.68rem;color:#8b949e;margin-top:.15rem;';
        loc.textContent = [geo.city, geo.country].filter(Boolean).join(', ') || '—';
        popup.appendChild(title);
        popup.appendChild(loc);
        marker.bindPopup(popup, { maxWidth: 200, className: 'f2b-map-popup' });
        marker.addTo(mapRef.current);
        serverMarkerRef.current = marker;
    }, [t]);

    const replayEvent = useCallback((e: LiveEvent) => {
        if (!mapRef.current || !serverGeo) return;
        // Smooth pan to show both source and server
        const bounds = L.latLngBounds([L.latLng(e.geo.lat, e.geo.lng), L.latLng(serverGeo.lat, serverGeo.lng)]);
        mapRef.current.flyToBounds(bounds, { padding: [60, 60], maxZoom: 5, duration: 1.2 });
        // Draw arc after a short delay so the map has panned
        setTimeout(() => drawAttackArc(e.geo.lat, e.geo.lng, e.geo, e.ip, e.jail), 300);
    }, [serverGeo, drawAttackArc]);

    const pollLiveEvents = useCallback(() => {
        const since = liveSinceRef.current;
        api.get<{ ok: boolean; events: LiveEvent[]; serverTime: number }>(`/api/plugins/fail2ban/map/events?since=${since}&limit=30`)
            .then(res => {
                if (!res.success || !res.result?.ok) return;
                const evts = res.result.events;
                if (evts.length > 0) {
                    setLiveEvents(prev => [...evts, ...prev].slice(0, 50));
                    const { addBan } = useNotificationStore.getState();
                    evts.forEach(e => {
                        drawAttackArc(e.geo.lat, e.geo.lng, e.geo, e.ip, e.jail);
                        addBan({ ip: e.ip, jail: e.jail, failures: e.failures, timeofban: e.timeofban });
                    });
                }
                liveSinceRef.current = res.result.serverTime;
            })
            .catch(() => {});
    }, [drawAttackArc]);

    useEffect(() => {
        if (!liveMode) {
            // Clean up attack lines and restore ban markers
            attackLinesRef.current.forEach(l => { try { l.remove(); } catch { /* already removed */ } });
            attackLinesRef.current = [];
            // Restore existing ban markers into cluster
            if (clusterRef.current) {
                clusterRef.current.clearLayers();
                for (const [, marker] of markerByIp.current) clusterRef.current.addLayer(marker);
            }
            setLiveEvents([]);
            // Remove server marker
            if (serverMarkerRef.current && mapRef.current) {
                serverMarkerRef.current.remove();
                serverMarkerRef.current = null;
            }
            return;
        }
        // Clear existing ban markers — live mode shows only attack arcs
        if (clusterRef.current) clusterRef.current.clearLayers();

        // Fetch server geo once
        if (!serverGeo) {
            api.get<{ ok: boolean; lat: number; lng: number; country: string; city: string }>('/api/plugins/fail2ban/map/server-geo')
                .then(res => {
                    if (res.success && res.result?.ok) setServerGeo({ lat: res.result.lat, lng: res.result.lng, country: res.result.country ?? '', city: res.result.city ?? '' });
                })
                .catch(() => {});
        } else {
            // serverGeo already available — add server marker immediately
            addServerMarker(serverGeo);
        }
        // Pre-load last 10 recent bans so the list is never empty on activation
        api.get<{ ok: boolean; events: LiveEvent[]; serverTime: number }>('/api/plugins/fail2ban/map/events?since=0&limit=10')
            .then(res => {
                if (!res.success || !res.result?.ok || res.result.events.length === 0) return;
                const newEvents = res.result.events;
                setLiveEvents(prev => mergeLiveEvents(prev, newEvents));
            })
            .catch(() => {});
        // Seed since = now − 60s for ongoing polling, then kickstart once before usePolling takes over.
        liveSinceRef.current = Math.floor(Date.now() / 1000) - 60;
        pollLiveEvents();
    }, [liveMode]); // eslint-disable-line react-hooks/exhaustive-deps
    // Recurring 5s poll — enabled only in liveMode, pauses when the tab is hidden.
    usePolling(pollLiveEvents, { interval: 5000, enabled: liveMode, immediate: false });

    // Re-run pollLiveEvents when serverGeo becomes available (first activation) + add server marker
    useEffect(() => {
        if (liveMode && serverGeo) {
            pollLiveEvents();
            addServerMarker(serverGeo);
        }
    }, [serverGeo]); // eslint-disable-line react-hooks/exhaustive-deps

    // ── Filter handlers ────────────────────────────────────────────────────────
    const handleCountryClick = useCallback((code: string) => {
        const next = filterCountry === code ? '' : code;
        setFilterCountry(next);
        setFilterRegion('');
        applyFilter(next, '');
        rebuildStats();
        if (next && mapRef.current) {
            
            const bounds = L.latLngBounds([]);
            for (const [ip, marker] of markerByIp.current) {
                const meta = metaByIp.current.get(ip);
                if (meta?.country === next) bounds.extend(marker.getLatLng());
            }
            if (bounds.isValid()) mapRef.current.fitBounds(bounds.pad(0.12));
        }
    }, [filterCountry, applyFilter, rebuildStats]);

    const handleRegionClick = useCallback((region: string) => {
        const next = filterRegion === region ? '' : region;
        setFilterRegion(next);
        applyFilter(filterCountry, next);
    }, [filterRegion, filterCountry, applyFilter]);

    const handleReset = useCallback(() => {
        setFilterCountry('');
        setFilterRegion('');
        applyFilter('', '');
        rebuildStats();
        mapRef.current?.setView([26, 12], 3);
    }, [applyFilter, rebuildStats]);

    // ── Render ─────────────────────────────────────────────────────────────────

    if (error) return <div style={{ padding: '2rem', color: '#e86a65', fontSize: '.85rem' }}>{error}</div>;

    const total = points.length;
    const countryCodes = Object.keys(countryStats).sort((a, b) => countryStats[b] - countryStats[a]);
    const cVals = Object.values(countryStats);
    const minC = Math.min(...cVals, 0); const maxC = Math.max(...cVals, 1);
    const regionCodes = Object.keys(regionStats).sort((a, b) => regionStats[b] - regionStats[a]);
    const rVals = Object.values(regionStats);
    const minR = Math.min(...rVals, 0); const maxR = Math.max(...rVals, 1);

    let headerLabel = t('fail2ban.map.onMap', { count: total });
    if (loading) headerLabel = t('fail2ban.map.loading');
    else if (liveMode) headerLabel = t('fail2ban.map.modeLive');

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '.75rem', height: 'calc(100vh - 165px)', overflow: 'hidden' }}>

            {/* Top bar */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '.75rem', flexShrink: 0 }}>
                <MapIcon style={{ width: 15, height: 15, color: '#58a6ff' }} />
                <span style={{ fontWeight: 600, fontSize: '.88rem', color: '#58a6ff' }}>
                    {headerLabel}
                </span>
                {!liveMode && !loading && total > 0 && mapReady && resolved < total && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '.4rem', padding: '.18rem .6rem', borderRadius: 20, background: 'rgba(227,179,65,.1)', border: '1px solid rgba(227,179,65,.25)' }}>
                        <svg width="11" height="11" viewBox="0 0 11 11" style={{ flexShrink: 0 }}>
                            <circle cx="5.5" cy="5.5" r="4.5" fill="none" stroke="rgba(227,179,65,.3)" strokeWidth="1.5"/>
                            <circle className="f2b-geo-spin" cx="5.5" cy="5.5" r="4.5" fill="none" stroke="#e3b341" strokeWidth="1.5"
                                strokeDasharray={`${Math.round((resolved / total) * 28.3)} 28.3`}
                                strokeLinecap="round"/>
                        </svg>
                        <span style={{ fontSize: '.72rem', color: '#e3b341', fontWeight: 600 }}>{resolved}/{total}</span>
                        <span style={{ fontSize: '.68rem', color: '#8b949e' }}>·</span>
                        <span style={{ fontSize: '.68rem', color: '#8b949e' }}>{t('fail2ban.map.remaining', { count: total - resolved })}</span>
                    </span>
                )}
                {!liveMode && !loading && total > 0 && mapReady && resolved >= total && total > 0 && (
                    <span style={{ fontSize: '.72rem', color: '#3fb950' }}>{t('fail2ban.map.geolocated', { count: total })}</span>
                )}
                {liveMode && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '.4rem', padding: '.18rem .6rem', borderRadius: 20, background: 'rgba(232,106,101,.08)', border: '1px solid rgba(232,106,101,.25)' }}>
                        <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#e86a65', display: 'inline-block', animation: 'f2b-pulse-ring .9s ease-out infinite', flexShrink: 0 }} />
                        <span style={{ fontSize: '.72rem', color: '#e86a65', fontWeight: 700 }}>{liveEvents.length}</span>
                        <span style={{ fontSize: '.68rem', color: '#8b949e' }}>{t('fail2ban.map.attemptsDetected', { count: liveEvents.length })}</span>
                    </span>
                )}

                {/* Live mode toggle */}
                <F2bTooltip color="red" title={t('fail2ban.map.modeLive')}
                    bodyNode={<div dangerouslySetInnerHTML={{ __html: t('fail2ban.map.liveBody') }} />}>
                    <button onClick={() => setLiveMode(m => !m)} style={{
                        display: 'inline-flex', alignItems: 'center', gap: '.3rem',
                        padding: '.2rem .65rem', fontSize: '.72rem', borderRadius: 6, cursor: 'pointer', fontWeight: 700,
                        border: `1px solid ${liveMode ? 'rgba(232,106,101,.6)' : '#30363d'}`,
                        background: liveMode ? 'rgba(232,106,101,.15)' : '#21262d',
                        color: liveMode ? '#e86a65' : '#8b949e',
                        marginLeft: 'auto',
                        animation: liveMode ? undefined : undefined,
                    }}>
                        <Zap style={{ width: 11, height: 11 }} />
                        Live
                        {liveMode && <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#e86a65', display: 'inline-block', animation: 'f2b-pulse-ring .9s ease-out infinite', flexShrink: 0 }} />}
                    </button>
                </F2bTooltip>

                {/* Source toggle */}
                <div style={{ display: 'flex', gap: '.25rem', background: '#21262d', border: '1px solid #30363d', borderRadius: 6, padding: '.15rem' }}>
                    <F2bTooltip color="red" title={t('fail2ban.map.activeBans')}
                        bodyNode={<div dangerouslySetInnerHTML={{ __html: t('fail2ban.map.activeBansBody') }} />}>
                        <button onClick={() => { setMapSource('live'); setLiveMode(false); }} style={{
                            padding: '.2rem .65rem', fontSize: '.72rem', borderRadius: 4, cursor: 'pointer', fontWeight: 600,
                            border: `1px solid ${!liveMode && mapSource === 'live' ? 'rgba(232,106,101,.4)' : 'transparent'}`,
                            background: !liveMode && mapSource === 'live' ? 'rgba(232,106,101,.15)' : 'transparent',
                            color: !liveMode && mapSource === 'live' ? '#e86a65' : '#8b949e',
                        }}>{t('fail2ban.map.activeBans')}</button>
                    </F2bTooltip>
                    <F2bTooltip color="blue" title={t('fail2ban.map.historySource')}
                        bodyNode={<div dangerouslySetInnerHTML={{ __html: t('fail2ban.map.historyBody') }} />}>
                        <button onClick={() => { setMapSource('history'); setLiveMode(false); }} style={{
                            padding: '.2rem .65rem', fontSize: '.72rem', borderRadius: 4, cursor: 'pointer', fontWeight: 600,
                            border: `1px solid ${!liveMode && mapSource === 'history' ? 'rgba(88,166,255,.4)' : 'transparent'}`,
                            background: !liveMode && mapSource === 'history' ? 'rgba(88,166,255,.15)' : 'transparent',
                            color: !liveMode && mapSource === 'history' ? '#58a6ff' : '#8b949e',
                        }}>{t('fail2ban.map.historySource')}</button>
                    </F2bTooltip>
                </div>

            </div>

            {/* Empty state */}
            {!loading && total === 0 && (
                <div style={{ ...card, padding: '3rem', textAlign: 'center' }}>
                    <div style={{ fontSize: '2.5rem', marginBottom: '.75rem' }}>🌐</div>
                    <p style={{ color: '#3fb950', fontWeight: 700, fontSize: '1rem', marginBottom: '.4rem' }}>{t('fail2ban.map.noIps')}</p>
                    <p style={{ color: '#8b949e', fontSize: '.82rem' }}>
                        {mapSource === 'live' ? t('fail2ban.map.noIpsLive') : t('fail2ban.map.noIpsHistory')}
                    </p>
                </div>
            )}

            {/* Map layout */}
            {(loading || total > 0) && (
                <div style={{ ...card, flex: 1, display: 'flex', overflow: 'hidden', position: 'relative' }}>

                    {/* Live attack feed — left panel */}
                    {liveMode && (
                        <aside style={{ width: 220, flexShrink: 0, borderRight: '1px solid #30363d', display: 'flex', flexDirection: 'column', background: '#0d1117' }}>
                            <div style={{ padding: '.5rem .75rem', borderBottom: '1px solid #30363d', display: 'flex', alignItems: 'center', gap: '.35rem', flexShrink: 0 }}>
                                <Zap style={{ width: 12, height: 12, color: '#e86a65' }} />
                                <span style={{ fontSize: '.72rem', fontWeight: 700, color: '#e86a65', letterSpacing: '.04em', textTransform: 'uppercase' as const }}>{t('fail2ban.map.liveFeed')}</span>
                                {serverGeo && <span style={{ marginLeft: 'auto', fontSize: '.6rem', color: '#555d69' }}>→ {serverGeo.city || serverGeo.country || '?'}</span>}
                            </div>
                            {liveEvents.length > 0 && (
                                <button onClick={() => replayEvent(liveEvents[0])}
                                    style={{ margin: '.4rem .5rem', padding: '.3rem .55rem', background: 'rgba(232,106,101,.08)', border: '1px solid rgba(232,106,101,.25)', borderRadius: 5, color: '#e86a65', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '.3rem', fontSize: '.68rem', fontWeight: 600 }}
                                    onMouseEnter={e => (e.currentTarget.style.background = 'rgba(232,106,101,.15)')}
                                    onMouseLeave={e => (e.currentTarget.style.background = 'rgba(232,106,101,.08)')}>
                                    <RotateCcw style={{ width: 11, height: 11 }} /> {t('fail2ban.map.replayAttack')}
                                </button>
                            )}
                            <div style={{ overflowY: 'auto', flex: 1 }}>
                                {liveEvents.length === 0 ? (
                                    <div style={{ padding: '.75rem', fontSize: '.72rem', color: '#555d69', fontStyle: 'italic', textAlign: 'center', marginTop: '.5rem' }}>
                                        {t('fail2ban.map.awaitingBans')}
                                        <div style={{ marginTop: '.4rem', display: 'flex', justifyContent: 'center' }}>
                                            <svg width="11" height="11" viewBox="0 0 11 11"><circle cx="5.5" cy="5.5" r="4.5" fill="none" stroke="rgba(232,106,101,.3)" strokeWidth="1.5"/><circle className="f2b-geo-spin" cx="5.5" cy="5.5" r="4.5" fill="none" stroke="#e86a65" strokeWidth="1.5" strokeDasharray="8 20" strokeLinecap="round"/></svg>
                                        </div>
                                    </div>
                                ) : liveEvents.map((e, i) => {
                                    const ago = Math.floor(Date.now() / 1000) - e.timeofban;
                                    const agoStr = fmtAgoShort(ago);
                                    const isRecent = ago < 10;
                                    return (
                                        <div key={`${e.ip}-${e.timeofban}-${i}`}
                                            role="button" tabIndex={0}
                                            onClick={() => replayEvent(e)}
                                            onKeyDown={ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); replayEvent(e); } }}
                                            title={t('fail2ban.map.replayArc')}
                                            style={{ padding: '.35rem .65rem', borderBottom: '1px solid rgba(255,255,255,.035)', background: isRecent ? 'rgba(232,106,101,.06)' : undefined, cursor: 'pointer', transition: 'background .15s' }}
                                            onMouseEnter={ev => (ev.currentTarget.style.background = 'rgba(232,106,101,.1)')}
                                            onMouseLeave={ev => (ev.currentTarget.style.background = isRecent ? 'rgba(232,106,101,.06)' : '')}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '.25rem', marginBottom: '.1rem' }}>
                                                {isRecent && <span style={{ width: 5, height: 5, borderRadius: '50%', background: '#e86a65', flexShrink: 0, display: 'inline-block' }} />}
                                                <span style={{ fontFamily: 'monospace', fontSize: '.68rem', color: isRecent ? '#e86a65' : '#c9d1d9', fontWeight: isRecent ? 700 : 400, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' as const }}>{e.ip}</span>
                                                <RotateCcw style={{ width: 9, height: 9, color: '#555d69', flexShrink: 0 }} />
                                                <span style={{ fontSize: '.58rem', color: '#444d56', flexShrink: 0 }}>{agoStr}</span>
                                            </div>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '.25rem', flexWrap: 'wrap' as const }}>
                                                <span style={{ fontSize: '.62rem', color: '#3fb950' }}>{e.jail}</span>
                                                {e.geo.city && <><span style={{ color: '#30363d' }}>·</span><span style={{ fontSize: '.6rem', color: '#8b949e' }}>{e.geo.city}</span></>}
                                                {e.geo.countryCode && <FlagImg code={e.geo.countryCode} size={11} />}
                                                {e.failures > 0 && <span style={{ fontSize: '.6rem', color: '#e3b341', marginLeft: 'auto' }}>{e.failures}×</span>}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </aside>
                    )}

                    {/* Map canvas */}
                    <div style={{ flex: 1, position: 'relative', minWidth: 0 }}>
                        <div ref={mapContainerRef} style={{ width: '100%', height: '100%', background: '#0d1117' }} />
                        {loading && (
                            <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(13,17,23,.7)', fontSize: '.85rem', color: '#8b949e', zIndex: 500 }}>
                                {t('fail2ban.map.loading')}
                            </div>
                        )}
                        {/* Toggle aside FAB */}
                        <button onClick={() => setAsideOpen(o => !o)} title={t('fail2ban.map.togglePanel')}
                            style={{ position: 'absolute', top: '.6rem', right: '.6rem', zIndex: 1000, width: 32, height: 32, borderRadius: 6, background: '#21262d', border: '1px solid #30363d', color: '#8b949e', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <SlidersHorizontal style={{ width: 14, height: 14 }} />
                        </button>
                    </div>

                    {/* Side panel */}
                    {asideOpen && (
                        <aside style={{ width: 240, flexShrink: 0, borderLeft: '1px solid #30363d', display: 'flex', flexDirection: 'column', overflowY: 'auto', background: '#161b22' }}>
                            <div style={{ ...cardH, borderBottom: '1px solid #30363d' }}>
                                <SlidersHorizontal style={{ width: 13, height: 13, color: '#39c5cf' }} />
                                <span style={{ fontWeight: 600, fontSize: '.82rem' }}>{t('fail2ban.map.controlsFilters')}</span>
                            </div>

                            {/* Country section — disabled in live mode */}
                            <div style={{ borderBottom: '1px solid #30363d', opacity: liveMode ? 0.3 : 1, pointerEvents: liveMode ? 'none' : undefined, transition: 'opacity .2s' }}>
                                <div style={{ padding: '.5rem .75rem .35rem', fontSize: '.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.05em', color: '#8b949e', display: 'flex', alignItems: 'center', gap: '.35rem' }}>
                                    <span style={{ fontSize: '.85rem' }}>🌍</span> {t('fail2ban.map.filterByCountry')}
                                </div>
                                <div style={{ padding: '0 .5rem .5rem' }}>
                                    {countryCodes.length === 0
                                        ? <span style={{ padding: '.25rem .25rem', fontSize: '.75rem', color: '#8b949e', display: 'block' }}>{t('fail2ban.map.awaitingData')}</span>
                                        : countryCodes.map(code => {
                                            const cnt = countryStats[code];
                                            const active = filterCountry === code;
                                            return (
                                                <button key={code} onClick={() => handleCountryClick(code)}
                                                    style={{ display: 'flex', alignItems: 'center', width: '100%', padding: '.28rem .4rem', borderRadius: 4, border: `1px solid ${active ? 'rgba(88,166,255,.35)' : 'transparent'}`, background: active ? 'rgba(88,166,255,.1)' : 'transparent', cursor: 'pointer', marginBottom: '.15rem', gap: '.35rem' }}>
                                                    <FlagImg code={countryCodeMap[code] ?? code} size={16} />
                                                    <span style={{ fontSize: '.73rem', color: active ? '#58a6ff' : '#e6edf3', flex: 1, textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{code === '??' ? t('fail2ban.map.unknownCountry') : code}</span>
                                                    <span style={{ fontSize: '.72rem', fontWeight: 700, color: heatColor(cnt, minC, maxC), flexShrink: 0 }}>{cnt}</span>
                                                </button>
                                            );
                                        })
                                    }
                                    {countryCodes.length > 0 && (
                                        <button onClick={handleReset} style={{ width: '100%', marginTop: '.25rem', padding: '.25rem', fontSize: '.72rem', borderRadius: 4, background: 'transparent', border: '1px solid #30363d', color: '#8b949e', cursor: 'pointer' }}>
                                            {t('fail2ban.map.resetFilters')}
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Region section — disabled in live mode */}
                            {filterCountry && !liveMode && (
                                <div style={{ borderBottom: '1px solid #30363d' }}>
                                    <div style={{ padding: '.5rem .75rem .35rem', fontSize: '.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.05em', color: '#8b949e', display: 'flex', alignItems: 'center', gap: '.35rem' }}>
                                        <span style={{ fontSize: '.85rem' }}>🗺️</span> {t('fail2ban.map.regionDetail')}
                                    </div>
                                    <div style={{ padding: '0 .5rem .5rem' }}>
                                        {regionCodes.length === 0
                                            ? <span style={{ padding: '.25rem', fontSize: '.75rem', color: '#8b949e', display: 'block' }}>{t('fail2ban.map.noRegion')}</span>
                                            : regionCodes.map(r => {
                                                const cnt = regionStats[r];
                                                const active = filterRegion === r;
                                                return (
                                                    <button key={r} onClick={() => handleRegionClick(r)}
                                                        style={{ display: 'flex', alignItems: 'center', width: '100%', padding: '.28rem .4rem', borderRadius: 4, border: `1px solid ${active ? 'rgba(188,140,255,.35)' : 'transparent'}`, background: active ? 'rgba(188,140,255,.08)' : 'transparent', cursor: 'pointer', marginBottom: '.15rem', gap: '.35rem' }}>
                                                        <span style={{ fontSize: '.73rem', color: active ? '#bc8cff' : '#e6edf3', flex: 1, textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r}</span>
                                                        <span style={{ fontSize: '.72rem', fontWeight: 700, color: heatColor(cnt, minR, maxR), flexShrink: 0 }}>{cnt}</span>
                                                    </button>
                                                );
                                            })
                                        }
                                    </div>
                                </div>
                            )}

                            {/* Help */}
                            <div style={{ padding: '.65rem .75rem' }}>
                                <div style={{ fontSize: '.7rem', color: '#8b949e', lineHeight: 1.5 }}>
                                    <strong style={{ color: '#e6edf3' }}>{t('fail2ban.map.helpCountry')}</strong>{t('fail2ban.map.helpCountryHint')}<br/>
                                    {t('fail2ban.map.helpResolve')}
                                </div>
                            </div>
                        </aside>
                    )}
                </div>
            )}
        </div>
    );
};
