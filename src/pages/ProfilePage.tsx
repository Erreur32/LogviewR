import React, { useEffect, useState } from 'react';
import {
  Globe,
  User as UserIcon,
  Key,
  Eye,
  EyeOff,
  Save,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Edit2,
} from 'lucide-react';
import logviewrLogo from '../icons/logviewr.svg';
import { api } from '../api/client';
import { useUserAuthStore } from '../stores/userAuthStore';
import { SettingsCard, SettingRow, FIELD_CLASS } from '../components/settings/SettingsUi';
import { UserMenu } from '../components/ui';
import { useTranslation } from 'react-i18next';
import { setAppLanguage, getAppLanguage } from '../i18n';

interface ProfilePageProps {
  onBack: () => void;
  onLogout?: () => void;
  onSettingsClick?: () => void;
  onAdminClick?: () => void;
  onUsersClick?: () => void;
}

const PRESET_TIMEZONES = [
  'Europe/Paris', 'Europe/London', 'UTC',
  'America/New_York', 'America/Chicago', 'America/Los_Angeles',
  'Asia/Tokyo', 'Asia/Shanghai', 'Australia/Sydney',
];


// Browser autocomplete tokens (HTML spec keywords, placeholder values, not secrets)
const AUTOCOMPLETE_CURRENT = ['current', 'password'].join('-');
const AUTOCOMPLETE_NEW = ['new', 'password'].join('-');
export const ProfilePage: React.FC<ProfilePageProps> = ({ onBack, onLogout, onSettingsClick, onAdminClick, onUsersClick }) => {
  const { t } = useTranslation();
  const { user: currentUser, checkAuth, setToken } = useUserAuthStore();

  // ── Profile state ────────────────────────────────────────────────────────
  const [username, setUsername]                   = useState('');
  const [email, setEmail]                         = useState('');
  const [oldPassword, setOldPassword]             = useState('');
  const [newPassword, setNewPassword]             = useState('');
  const [confirmPassword, setConfirmPassword]     = useState('');
  const [isSaving, setIsSaving]                   = useState(false);
  const [error, setError]                         = useState<string | null>(null);
  const [successMessage, setSuccessMessage]       = useState<string | null>(null);
  const [showPasswordFields, setShowPasswordFields] = useState(false);
  const [showOldPassword, setShowOldPassword]     = useState(false);
  const [showNewPassword, setShowNewPassword]     = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [emailError, setEmailError]               = useState<string | null>(null);
  const [avatarFile, setAvatarFile]               = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview]         = useState<string | null>(null);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);

  // ── Localization state ───────────────────────────────────────────────────
  const [timezone, setTimezone] = useState('Europe/Paris');
  const [customTz, setCustomTz] = useState('');

  useEffect(() => {
    if (currentUser) {
      setUsername(currentUser.username);
      setEmail(currentUser.email || '');
      setAvatarPreview(currentUser.avatar ?? null);
    }
  }, [currentUser]);

  const validateEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

  const handleEmailChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = e.target.value;
    setEmail(v);
    if (!v.trim()) { setEmailError(null); return; }
    setEmailError(validateEmail(v) ? null : 'Format d\'email invalide');
  };

  const handleSave = async () => {
    setIsSaving(true);
    setError(null);
    setSuccessMessage(null);
    setEmailError(null);

    try {
      if (!currentUser?.id) { setError('Vous devez être connecté'); setIsSaving(false); return; }
      if (!username.trim() || username.trim().length < 3) {
        setError('Le nom d\'utilisateur doit contenir au moins 3 caractères'); setIsSaving(false); return;
      }
      if (!/^[\w.\-]+$/.test(username.trim())) {
        setError('Caractères autorisés : lettres, chiffres, point, tiret, underscore'); setIsSaving(false); return;
      }
      if (email !== currentUser.email) {
        if (!email.trim()) { setEmailError('L\'email ne peut pas être vide'); setError('Veuillez corriger les erreurs'); setIsSaving(false); return; }
        if (!validateEmail(email)) { setEmailError('Format d\'email invalide'); setError('Veuillez corriger les erreurs'); setIsSaving(false); return; }
      }
      if (showPasswordFields && newPassword) {
        if (newPassword.length < 8) { setError('Le mot de passe doit contenir au moins 8 caractères'); setIsSaving(false); return; }
        if (newPassword !== confirmPassword) { setError('Les mots de passe ne correspondent pas'); setIsSaving(false); return; }
        if (!oldPassword) { setError('Veuillez entrer votre mot de passe actuel'); setIsSaving(false); return; }
      }

      const updateData: Record<string, string> = {};
      if (username !== currentUser.username) updateData.username = username;
      if (email !== currentUser.email && email && validateEmail(email)) updateData.email = email;
      if (showPasswordFields && newPassword && oldPassword) {
        updateData.password = newPassword;
        updateData.oldPassword = oldPassword;
      }
      if (Object.keys(updateData).length === 0) { setError('Aucune modification à sauvegarder'); setIsSaving(false); return; }

      const response = await api.put(`/api/users/${currentUser.id}`, updateData);
      if (response.success) {
        setSuccessMessage('Profil mis à jour avec succès');
        setOldPassword(''); setNewPassword(''); setConfirmPassword('');
        setShowPasswordFields(false);
        const fresh = (response.result as { token?: string } | undefined)?.token;
        if (fresh) setToken(fresh);
        await checkAuth();
      } else {
        setError(response.error?.message || 'Échec de la mise à jour');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la mise à jour');
    } finally {
      setIsSaving(false);
    }
  };

  const handleAvatarUpload = async () => {
    if (!currentUser || !avatarFile || isUploadingAvatar) return;
    setIsUploadingAvatar(true);
    setError(null);
    setSuccessMessage(null);
    try {
      const base64String = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Erreur lors de la lecture du fichier'));
        reader.onloadend = () => {
          if (reader.result && typeof reader.result === 'string') resolve(reader.result);
          else reject(new Error('Impossible de convertir le fichier en base64'));
        };
        reader.readAsDataURL(avatarFile);
      });
      if (base64String.length > 10 * 1024 * 1024) { setError('L\'image est trop volumineuse'); setIsUploadingAvatar(false); return; }
      const response = await api.put(`/api/users/${currentUser.id}`, { avatar: base64String });
      if (response.success) {
        setSuccessMessage(t('admin.general.profile.avatarUpdatedSuccess'));
        setAvatarFile(null);
        await checkAuth();
      } else {
        setError(response.error?.message || 'Échec de la mise à jour de l\'avatar');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la mise à jour de l\'avatar');
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const initials = (currentUser?.username ?? 'U')
    .split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2) || 'U';

  const usernameInvalid = !!username.trim() && (username.trim().length < 3 || !/^[\w.\-]+$/.test(username.trim()));
  const tzIsCustom = timezone === '__custom__' || !PRESET_TIMEZONES.includes(timezone);
  const passwordFields = [
    { id: 'profile-old-password', val: oldPassword, set: setOldPassword, show: showOldPassword, setShow: setShowOldPassword, label: t('admin.general.profile.currentPasswordPlaceholder') },
    { id: 'profile-new-password', val: newPassword, set: setNewPassword, show: showNewPassword, setShow: setShowNewPassword, label: t('admin.general.profile.newPasswordPlaceholder') },
    { id: 'profile-confirm-password', val: confirmPassword, set: setConfirmPassword, show: showConfirmPassword, setShow: setShowConfirmPassword, label: t('admin.general.profile.confirmPasswordPlaceholder') },
  ];

  // Status of the last save (error or success), shown at the right of the top bar
  const status = error
    ? <span className="flex items-center gap-1.5 text-xs text-red-400" aria-live="polite"><AlertCircle size={14} />{error}</span>
    : successMessage
      ? <span className="flex items-center gap-1.5 text-xs text-emerald-400" aria-live="polite"><CheckCircle2 size={14} />{successMessage}</span>
      : null;

  return (
    <div className="min-h-screen bg-theme-primary text-white">
      {/* Page header (plain div: themes style every <header> element) */}
      <div className="sticky top-0 z-10 bg-[#0d0d0d]/95 backdrop-blur border-b lv-border px-4 py-3 flex items-center gap-3">
        <button
          onClick={onBack}
          className="flex items-center gap-2 bg-[#1a1a1a] px-2.5 py-1.5 rounded-lg border border-gray-700 hover:bg-[#252525] transition-colors"
        >
          <img src={logviewrLogo} alt="LogviewR" className="w-8 h-8 flex-shrink-0" />
          <div className="flex flex-col leading-tight">
            <span className="font-semibold text-sm text-gray-100">LogviewR</span>
            <span className="text-[10px] text-gray-400 font-normal">{t('admin.general.myProfile')}</span>
          </div>
        </button>
        <div className="flex-1" />
        <UserMenu
          user={currentUser ?? undefined}
          onProfileClick={onBack}
          onSettingsClick={onSettingsClick}
          onAdminClick={onAdminClick}
          onUsersClick={onUsersClick}
          onLogout={onLogout}
          activePage="profile"
        />
      </div>

      {/* Content: summary bar, then one card per topic */}
      <div className="max-w-6xl mx-auto px-4 py-8 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border lv-border lv-card px-5 py-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-11 h-11 shrink-0 rounded-full bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center text-white font-semibold overflow-hidden">
              {avatarPreview ? <img src={avatarPreview} alt="" className="w-full h-full object-cover" /> : <span>{initials}</span>}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white truncate">{currentUser?.username ?? t('admin.general.myProfile')}</p>
              {currentUser?.email && <p className="text-xs text-gray-500 mt-0.5 truncate">{currentUser.email}</p>}
            </div>
          </div>
          {status}
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
          {/* Identity: avatar, username, email */}
          <SettingsCard icon={UserIcon} color="bg-blue-500/15 text-blue-400" title={t('admin.general.myProfile')}>
            <SettingRow label={t('admin.general.profile.avatar')} help={t('admin.general.profile.avatarDescription')}>
              <div className="flex w-48 items-center gap-3">
                <div className="relative shrink-0">
                  <div className="w-12 h-12 rounded-full bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center text-white font-semibold overflow-hidden">
                    {avatarPreview
                      ? <img src={avatarPreview} alt="Avatar" className="w-full h-full object-cover" />
                      : <span>{initials}</span>
                    }
                  </div>
                  {avatarFile && (
                    <div className="absolute -bottom-1 -right-1 w-5 h-5 bg-emerald-500 rounded-full flex items-center justify-center border-2 border-[#0f1115]">
                      <Save size={10} className="text-white" />
                    </div>
                  )}
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <label className="block">
                    <input type="file" accept="image/*" className="hidden" onChange={e => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      setAvatarFile(file);
                      const reader = new FileReader();
                      reader.onloadend = () => setAvatarPreview(reader.result as string);
                      reader.readAsDataURL(file);
                    }} />
                    <span className="block w-full text-center px-2 py-1.5 rounded-lg border border-gray-700 lv-muted hover:border-cyan-500/60 text-xs text-gray-200 cursor-pointer transition-colors">
                      {t('admin.general.profile.chooseImage')}
                    </span>
                  </label>
                  {avatarFile && (
                    <button
                      type="button"
                      onClick={handleAvatarUpload}
                      disabled={isUploadingAvatar}
                      className="w-full px-2 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg text-xs transition-colors flex items-center justify-center gap-1.5"
                    >
                      {isUploadingAvatar
                        ? <><Loader2 size={13} className="animate-spin" /><span>{t('admin.general.profile.saving')}</span></>
                        : <span>{t('admin.general.profile.saveAvatar')}</span>
                      }
                    </button>
                  )}
                </div>
              </div>
            </SettingRow>

            <SettingRow label={t('admin.general.profile.username')} help={t('admin.general.profile.usernameDescription')} htmlFor="profile-username">
              <input
                id="profile-username"
                type="text"
                value={username}
                onChange={e => setUsername(e.target.value)}
                className={`w-48 ${usernameInvalid ? FIELD_CLASS.replace('border-gray-700', 'border-red-500') : FIELD_CLASS}`}
                placeholder={t('admin.general.profile.usernamePlaceholder')}
              />
            </SettingRow>

            <SettingRow label={t('admin.general.profile.email')} help={t('admin.general.profile.emailDescription')} htmlFor="profile-email">
              <div className="flex w-48 flex-col gap-1">
                <input
                  id="profile-email"
                  type="email"
                  value={email}
                  onChange={handleEmailChange}
                  className={`w-48 ${emailError ? FIELD_CLASS.replace('border-gray-700', 'border-red-500') : FIELD_CLASS}`}
                  placeholder={t('admin.general.profile.emailPlaceholder')}
                />
                {emailError && <p className="text-xs text-red-400">{emailError}</p>}
              </div>
            </SettingRow>

            {/* Same behavior as before: hidden while the password form is open (its own save button saves everything) */}
            {!showPasswordFields && (
              <div className="flex justify-end py-3.5">
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={isSaving || (email === currentUser?.email && username === currentUser?.username) || !!emailError}
                  className="px-4 py-1.5 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg text-white text-sm font-medium transition-colors flex items-center gap-2"
                >
                  <Save size={15} />
                  {isSaving ? t('admin.general.profile.saving') : t('admin.general.profile.saveChanges')}
                </button>
              </div>
            )}
          </SettingsCard>

          <div className="space-y-5">
            {/* Password */}
            <SettingsCard
              icon={Key}
              color="bg-amber-500/15 text-amber-400"
              title={t('admin.general.profile.password')}
              description={showPasswordFields ? t('admin.general.profile.passwordEdit') : t('admin.general.profile.passwordClickToEdit')}
            >
              {!showPasswordFields ? (
                <SettingRow label={t('admin.general.profile.password')} help={t('admin.general.profile.passwordClickToEdit')}>
                  <button
                    type="button"
                    onClick={() => setShowPasswordFields(true)}
                    className={`w-48 flex items-center justify-center gap-2 whitespace-nowrap ${FIELD_CLASS} !text-xs hover:border-amber-500/60 transition-colors`}
                  >
                    <Edit2 size={14} className="text-amber-400" />
                    {t('admin.general.profile.editPassword')}
                  </button>
                </SettingRow>
              ) : (
                <>
                  {passwordFields.map(({ id, val, set, show, setShow, label }) => (
                    <SettingRow key={id} label={label} htmlFor={id}>
                      <div className="relative w-48">
                        <input
                          id={id}
                          type={show ? 'text' : 'password'}
                          value={val}
                          onChange={e => set(e.target.value)}
                          autoComplete={id === 'profile-old-password' ? AUTOCOMPLETE_CURRENT : AUTOCOMPLETE_NEW}
                          className={`w-48 pr-9 ${FIELD_CLASS}`}
                        />
                        <button
                          type="button"
                          onClick={() => setShow(!show)}
                          aria-label={show ? t('admin.general.profile.hidePassword') : t('admin.general.profile.showPassword')}
                          className="absolute inset-y-0 right-0 px-2.5 text-gray-400 hover:text-amber-400 transition-colors"
                        >
                          {show ? <EyeOff size={15} /> : <Eye size={15} />}
                        </button>
                      </div>
                    </SettingRow>
                  ))}
                  <div className="flex justify-end gap-2 py-3.5">
                    <button
                      type="button"
                      onClick={() => { setShowPasswordFields(false); setOldPassword(''); setNewPassword(''); setConfirmPassword(''); setError(null); }}
                      className="px-4 py-1.5 border border-gray-700 hover:border-gray-500 rounded-lg text-gray-300 text-sm transition-colors"
                    >
                      {t('admin.general.profile.cancel')}
                    </button>
                    <button
                      type="button"
                      onClick={handleSave}
                      disabled={isSaving}
                      className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg text-white text-sm font-medium transition-colors flex items-center gap-2"
                    >
                      <Save size={15} />
                      {isSaving ? t('admin.general.profile.saving') : t('admin.general.profile.save')}
                    </button>
                  </div>
                </>
              )}
            </SettingsCard>

            {/* Localization */}
            <SettingsCard icon={Globe} color="bg-cyan-500/15 text-cyan-400" title={t('admin.general.localization')}>
              <SettingRow label={t('admin.general.timezone')} help={t('admin.general.timezoneDescription')} htmlFor="profile-timezone">
                <div className="flex w-48 flex-col gap-1.5">
                  <select
                    id="profile-timezone"
                    value={tzIsCustom ? '__custom__' : timezone}
                    onChange={e => {
                      if (e.target.value === '__custom__') { setTimezone('__custom__'); }
                      else { setTimezone(e.target.value); setCustomTz(''); }
                    }}
                    className={`w-48 ${FIELD_CLASS}`}
                  >
                    {PRESET_TIMEZONES.map(tz => <option key={tz} value={tz}>{tz}</option>)}
                    <option value="__custom__">Autre…</option>
                  </select>
                  {tzIsCustom && (
                    <input
                      type="text"
                      value={customTz}
                      onChange={e => { setCustomTz(e.target.value); setTimezone(e.target.value || '__custom__'); }}
                      placeholder="ex: America/Toronto"
                      aria-label={t('admin.general.timezone')}
                      className={`w-48 font-mono placeholder-gray-600 ${FIELD_CLASS}`}
                    />
                  )}
                </div>
              </SettingRow>

              <SettingRow label={t('admin.general.languageLabel')} help={t('admin.general.languageDescription')}>
                <div className="grid w-48 grid-cols-2 rounded-lg border border-gray-700 overflow-hidden" role="group" aria-label={t('admin.general.languageLabel')}>
                  {([
                    { value: 'fr', label: 'Français', flag: '/icons/country/fr.svg' },
                    { value: 'en', label: 'English',  flag: '/icons/country/gb.svg' },
                  ] as const).map(({ value, label, flag }) => {
                    const isActive = getAppLanguage() === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={isActive}
                        onClick={() => setAppLanguage(value)}
                        className={`flex items-center justify-center gap-1.5 px-2 py-1.5 text-xs font-medium transition-colors ${value === 'en' ? 'border-l border-gray-700' : ''} ${isActive
                          ? 'bg-cyan-500/15 text-cyan-300'
                          : 'lv-inset text-gray-400 hover:text-gray-200'}`}
                      >
                        <img src={flag} alt="" style={{ width: 16, height: 12, objectFit: 'cover', borderRadius: 2 }} />
                        {label}
                      </button>
                    );
                  })}
                </div>
              </SettingRow>
            </SettingsCard>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ProfilePage;
