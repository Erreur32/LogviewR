/**
 * Notice on the built-in Fail2ban page: the module will be removed in favour of BanviewR.
 * Hidden once the BanviewR integration is set up. Inline styles, like the rest of this page.
 */

import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { useBanviewrStore, banviewrGuideUrl } from '../../stores/banviewrStore';
import { useUserAuthStore } from '../../stores';

const buttonStyle: React.CSSProperties = {
  padding: '.3rem .7rem',
  borderRadius: 6,
  fontSize: '.78rem',
  fontWeight: 500,
  textDecoration: 'none',
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};

export const BanviewrNotice: React.FC = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { status, fetchStatus } = useBanviewrStore();
  const isAdmin = useUserAuthStore((s) => s.user?.role === 'admin');

  useEffect(() => { fetchStatus(); }, [fetchStatus]);

  if (!status || status.configured) return null;

  return (
    <div
      role="status"
      style={{
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '.6rem .9rem',
        padding: '.55rem .85rem',
        background: 'rgba(56,139,253,.10)',
        borderBottom: '1px solid rgba(56,139,253,.4)',
        color: '#e6edf3',
        fontSize: '.82rem',
        flexShrink: 0,
      }}
    >
      <ShieldCheck size={18} style={{ color: '#58a6ff', flexShrink: 0 }} />
      <div style={{ flex: 1, minWidth: 240 }}>
        <strong>{t('banviewr.notice.title')}</strong>{' '}
        <span style={{ color: '#8b949e' }}>{t('banviewr.notice.body')}</span>
      </div>
      <a
        href={banviewrGuideUrl(i18n.language)}
        target="_blank"
        rel="noopener noreferrer"
        style={{ ...buttonStyle, border: '1px solid #30363d', color: '#e6edf3', background: '#21262d' }}
      >
        {t('banviewr.notice.guide')}
      </a>
      {isAdmin && (
        <button
          type="button"
          onClick={() => navigate('/settings/banviewr')}
          style={{ ...buttonStyle, border: '1px solid rgba(56,139,253,.6)', color: '#fff', background: '#1f6feb' }}
        >
          {t('banviewr.notice.configure')}
        </button>
      )}
    </div>
  );
};
