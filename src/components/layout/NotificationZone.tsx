/**
 * Messages of the app (notificationStore), top right, just under the header. Mounted once, in main.tsx: some pages,
 * such as the administration, have a header of their own.
 */

import React, { useLayoutEffect, useState } from 'react';
import { AlertTriangle, CheckCircle, X as XIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNotificationStore, type AppNotification } from '../../stores/notificationStore';

interface NotifFrameProps {
  stripeColor: string;
  borderColor: string;
  minWidth?: number;
  onDismiss: () => void;
  closeTitle: string;
  children: React.ReactNode;
}

const NotifFrame: React.FC<NotifFrameProps> = ({ stripeColor, borderColor, minWidth = 280, onDismiss, closeTitle, children }) => (
  <div style={{
    display: 'flex', alignItems: 'stretch',
    background: '#161b22', border: `1px solid ${borderColor}`,
    borderRadius: 8, overflow: 'hidden',
    boxShadow: '0 2px 12px rgba(0,0,0,.5)',
    animation: 'notif-slide-in .18s ease-out',
    flexShrink: 0, minWidth, maxWidth: 480,
  }}>
    <div style={{ width: 3, flexShrink: 0, background: stripeColor }} />
    {children}
    <button onClick={onDismiss} title={closeTitle}
      style={{ background: 'none', border: 'none', borderLeft: '1px solid #21262d', color: '#555d69', cursor: 'pointer', padding: '0 .5rem', flexShrink: 0, display: 'flex', alignItems: 'center' }}>
      <XIcon size={11} />
    </button>
  </div>
);

const NotifCard: React.FC<{ n: AppNotification; onDismiss: () => void }> = ({ n, onDismiss }) => {
  const { t } = useTranslation();
  const closeTitle = t('common.hide');

  const okColor = n.ok ? '#3fb950' : '#e86a65';
  const okBord  = n.ok ? 'rgba(63,185,80,.45)' : 'rgba(232,106,101,.45)';
  return (
    <NotifFrame stripeColor={okColor} borderColor={okBord} onDismiss={onDismiss} closeTitle={closeTitle}>
      <div style={{ flex: 1, padding: '.45rem .65rem', display: 'flex', alignItems: 'center', gap: '.45rem', minWidth: 0 }}>
        {n.ok
          ? <CheckCircle style={{ width: 12, height: 12, color: okColor, flexShrink: 0 }} />
          : <AlertTriangle style={{ width: 12, height: 12, color: okColor, flexShrink: 0 }} />}
        <span style={{ fontSize: '.78rem', color: okColor, fontWeight: 500, overflowWrap: 'anywhere' }}>{n.message}</span>
      </div>
    </NotifFrame>
  );
};

const GAP = 8;

/** Under the header of the page and its warning strips (data-under-header), or at the top once they are scrolled away */
function useTopUnderHeader(isShown: boolean): number {
  const [top, setTop] = useState(60);
  useLayoutEffect(() => {
    if (!isShown) return;
    const measure = () => {
      const bars = [document.querySelector('header'), ...document.querySelectorAll('[data-under-header]')];
      setTop(Math.max(0, ...bars.map((bar) => bar?.getBoundingClientRect().bottom ?? 0)) + GAP);
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, { passive: true });
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure);
    };
  }, [isShown]);
  return top;
}

export const NotificationZone: React.FC = () => {
  const { t } = useTranslation();
  const { notifications, dismiss, dismissAll } = useNotificationStore();
  const top = useTopUnderHeader(notifications.length > 0);
  if (notifications.length === 0) return null;
  return (
    <div style={{
      position: 'fixed', top, right: 16,
      display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6,
      maxWidth: 'min(92vw, 520px)',
      zIndex: 60,
      pointerEvents: 'none',
    }}>
      <style>{`@keyframes notif-slide-in { from { opacity:0; transform:translateX(12px) scale(.96); } to { opacity:1; transform:translateX(0) scale(1); } }`}</style>
      {notifications.length >= 2 && (
        <button onClick={dismissAll} title={t('common.hide')}
          style={{
            pointerEvents: 'auto',
            background: '#161b22', border: '1px solid #30363d',
            borderRadius: 6, padding: '.15rem .45rem',
            color: '#8b949e', fontSize: '.7rem', cursor: 'pointer',
            display: 'flex', alignItems: 'center', gap: 4,
            boxShadow: '0 2px 8px rgba(0,0,0,.5)',
          }}>
          <XIcon size={10} />
          <span>×{notifications.length}</span>
        </button>
      )}
      {notifications.map(n => (
        <div key={n.id} style={{ pointerEvents: 'auto' }}>
          <NotifCard n={n} onDismiss={() => dismiss(n.id)} />
        </div>
      ))}
    </div>
  );
};
