/**
 * User Registration Modal
 * 
 * Modal for creating the first admin user when no users exist
 */

import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';
import React, { useState, useEffect } from 'react';
import { X, UserPlus, AlertCircle, CheckCircle, AlertTriangle, Eye, EyeOff } from 'lucide-react';
import { api } from '../../api/client';
import { useUserAuthStore } from '../../stores/userAuthStore';

const USERNAME_RE = /^[a-zA-Z0-9_.-]*$/;

function pwdStrength(pwd: string): { score: number; label: string; color: string } {
    if (!pwd) return { score: 0, label: '', color: '' };
    let s = 0;
    if (pwd.length >= 8) s++;
    if (pwd.length >= 12) s++;
    if (/[A-Z]/.test(pwd)) s++;
    if (/[0-9]/.test(pwd)) s++;
    if (/[^a-zA-Z0-9]/.test(pwd)) s++;
    if (s <= 1) return { score: 1, label: i18n.t('account.weak'), color: '#ef4444' };
    if (s <= 3) return { score: 2, label: i18n.t('account.medium'), color: '#f59e0b' };
    return { score: 3, label: i18n.t('account.strong'), color: '#22c55e' };
}

interface UserRegistrationModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSuccess?: () => void;
}

export const UserRegistrationModal: React.FC<UserRegistrationModalProps> = ({ isOpen, onClose, onSuccess }) => {
    const { t } = useTranslation();
    const { login } = useUserAuthStore();
    const [formData, setFormData] = useState({
        username: '',
        email: '',
        password: '',
        confirmPassword: ''
    });
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState(false);
    const [showPassword, setShowPassword] = useState(false);
    const [showConfirm, setShowConfirm] = useState(false);
    const [usernameError, setUsernameError] = useState<string | null>(null);
    const [jwtSecretWarning, setJwtSecretWarning] = useState<{ isDefault: boolean; message: string } | null>(null);
    
    // Check JWT_SECRET status when modal opens
    useEffect(() => {
        if (isOpen) {
            const checkJwtSecret = async () => {
                try {
                    const response = await api.get<{ jwtSecretIsDefault: boolean; message: string }>('/api/system/security-status');
                    if (response.success && response.result) {
                        if (response.result.jwtSecretIsDefault) {
                            setJwtSecretWarning({
                                isDefault: true,
                                message: response.result.message
                            });
                        } else {
                            setJwtSecretWarning(null);
                        }
                    }
                } catch (err) {
                    // Silently fail - don't block registration if check fails
                    console.error('Failed to check JWT_SECRET status:', err);
                }
            };
            checkJwtSecret();
        }
    }, [isOpen]);

    if (!isOpen) return null;

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);
        setSuccess(false);

        // Validation
        if (!formData.username || !formData.email || !formData.password) {
            setError(t('account.allRequired'));
            return;
        }
        if (formData.username.length < 3) { setError(t('account.usernameTooShort')); return; }
        if (!USERNAME_RE.test(formData.username)) { setError(t('account.usernameInvalid')); return; }
        if (formData.password.length < 8) { setError(t('account.passwordTooShort')); return; }
        if (formData.password.length > 72) { setError(t('account.passwordTooLong')); return; }
        if (formData.password !== formData.confirmPassword) { setError(t('account.passwordMismatch')); return; }

        setIsLoading(true);

        try {
            // Register the user
            const response = await api.post('/api/users/register', {
                username: formData.username,
                email: formData.email,
                password: formData.password,
                role: 'admin' // First user is always admin
            });

            if (response.success) {
                setSuccess(true);
                
                // Auto-login after registration
                setTimeout(async () => {
                    const loginSuccess = await login(formData.username, formData.password);
                    if (loginSuccess) {
                        setFormData({ username: '', email: '', password: '', confirmPassword: '' });
                        onSuccess?.();
                        onClose();
                    }
                }, 1000);
            } else {
                setError(response.error?.message || t('account.createFailed'));
            }
        } catch (err: any) {
            const errorMessage = err?.error?.message || err?.message || t('account.createFailed');
            setError(errorMessage);
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm">
            <div className="bg-[#121212] border border-gray-700 rounded-lg p-6 w-full max-w-md">
                <div className="flex items-center justify-between mb-6">
                    <h2 className="text-xl font-semibold text-white flex items-center gap-2">
                        <UserPlus size={20} />
                        {t('account.createAdmin')}
                    </h2>
                    <button
                        onClick={onClose}
                        className="text-gray-400 hover:text-white transition-colors"
                        disabled={isLoading}
                    >
                        <X size={20} />
                    </button>
                </div>

                {jwtSecretWarning && jwtSecretWarning.isDefault && (
                    <div className="bg-amber-900/30 border border-amber-700 rounded-lg p-4 mb-4">
                        <div className="flex items-start gap-3">
                            <AlertTriangle size={20} className="text-amber-400 mt-0.5 flex-shrink-0" />
                            <div className="flex-1">
                                <h3 className="text-sm font-semibold text-amber-400 mb-2">
                                    {t('account.secretTooShort')}
                                </h3>
                                <p className="text-xs text-amber-300 mb-3">
                                    {t('account.secretRisk')}
                                    <strong className="text-amber-200">{' '}{t('account.secretReplace')}</strong>
                                </p>
                                <div className="bg-amber-950/50 border border-amber-800 rounded p-3 mb-3">
                                    <p className="text-xs font-semibold text-amber-200 mb-2">{t('account.howToFix')}</p>
                                    <ol className="text-xs text-amber-300 space-y-1.5 list-decimal list-inside">
                                        <li>
                                            <strong>{t('account.generateSecret')}</strong>
                                            <code className="block mt-1 px-2 py-1 bg-black/50 rounded text-amber-100 font-mono text-[10px]">
                                                openssl rand -base64 32
                                            </code>
                                        </li>
                                        <li>
                                            <strong>Docker Compose :</strong>{' '}{t('account.addToFile')}{' '}<code className="text-amber-200">.env</code>{' '}{t('account.or')}{' '}<code className="text-amber-200">docker-compose.yml</code> :
                                            <code className="block mt-1 px-2 py-1 bg-black/50 rounded text-amber-100 font-mono text-[10px]">
                                                JWT_SECRET=votre_secret_genere_ici
                                            </code>
                                        </li>
                                        <li>
                                            <strong>{t('account.restart')}</strong>
                                            <code className="block mt-1 px-2 py-1 bg-black/50 rounded text-amber-100 font-mono text-[10px]">
                                                docker-compose restart
                                            </code>
                                        </li>
                                    </ol>
                                </div>
                                <p className="text-xs text-amber-300/80 italic">
                                    {t('account.secretWillClear')}
                                </p>
                            </div>
                        </div>
                    </div>
                )}

                {success ? (
                    <div className="space-y-4">
                        <div className="bg-green-900/30 border border-green-700 rounded p-4 flex items-start gap-3">
                            <CheckCircle size={20} className="text-green-400 mt-0.5 flex-shrink-0" />
                            <div>
                                <p className="text-green-400 font-medium">{t('account.created')}</p>
                                <p className="text-green-300 text-sm mt-1">{t('account.loggingIn')}</p>
                            </div>
                        </div>
                    </div>
                ) : (
                    <form onSubmit={handleSubmit} className="space-y-4">
                        <div className="bg-blue-900/30 border border-blue-700 rounded p-3 text-blue-300 text-sm">
                            <p className="font-medium mb-1">{t('account.firstUser')}</p>
                            <p>{t('account.firstUserHelp')}</p>
                        </div>

                        {error && (
                            <div className="bg-red-900/30 border border-red-700 rounded p-3 flex items-start gap-2 text-red-400 text-sm">
                                <AlertCircle size={16} className="mt-0.5 flex-shrink-0" />
                                <span>{error}</span>
                            </div>
                        )}

                        <div>
                            <label htmlFor="username" className="block text-sm text-gray-400 mb-2">
                                {t('account.username')}
                            </label>
                            <input
                                id="username"
                                name="username"
                                type="text"
                                value={formData.username}
                                onChange={(e) => {
                                    const v = e.target.value;
                                    setFormData({ ...formData, username: v });
                                    if (v.length > 0 && v.length < 3) setUsernameError(t('account.min3'));
                                    else if (!USERNAME_RE.test(v)) setUsernameError(t('account.charsOnly'));
                                    else setUsernameError(null);
                                }}
                                className={`w-full bg-[#1a1a1a] border rounded px-3 py-2 text-white focus:outline-none focus:border-blue-500 ${usernameError ? 'border-red-600' : 'border-gray-700'}`}
                                required
                                autoFocus
                                disabled={isLoading}
                                maxLength={30}
                            />
                            {usernameError && <p className="text-xs text-red-400 mt-1">{usernameError}</p>}
                            {!usernameError && <p className="text-xs text-gray-600 mt-1">{t('account.usernameHelp')}</p>}
                        </div>

                        <div>
                            <label htmlFor="email" className="block text-sm text-gray-400 mb-2">
                                {t('account.email')}
                            </label>
                            <input
                                id="email"
                                name="email"
                                type="email"
                                value={formData.email}
                                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                                className="w-full bg-[#1a1a1a] border border-gray-700 rounded px-3 py-2 text-white focus:outline-none focus:border-blue-500"
                                required
                                disabled={isLoading}
                                maxLength={254}
                            />
                        </div>

                        <div>
                            <label htmlFor="password" className="block text-sm text-gray-400 mb-2">
                                {t('account.password')}
                            </label>
                            <div className="relative">
                                <input
                                    id="password"
                                    name="password"
                                    type={showPassword ? 'text' : 'password'}
                                    value={formData.password}
                                    onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                                    className="w-full bg-[#1a1a1a] border border-gray-700 rounded px-3 py-2 pr-10 text-white focus:outline-none focus:border-blue-500"
                                    required
                                    disabled={isLoading}
                                    minLength={8}
                                    maxLength={72}
                                />
                                <button type="button" onClick={() => setShowPassword(v => !v)}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300" tabIndex={-1}>
                                    {showPassword ? <EyeOff size={16}/> : <Eye size={16}/>}
                                </button>
                            </div>
                            {formData.password && (() => {
                                const s = pwdStrength(formData.password);
                                return (
                                    <div className="mt-1.5">
                                        <div className="flex gap-1 h-1.5">
                                            {[1,2,3].map(i => (
                                                <div key={i} className="flex-1 rounded-full transition-colors"
                                                    style={{ backgroundColor: i <= s.score ? s.color : '#374151' }} />
                                            ))}
                                        </div>
                                        <p className="text-xs mt-1" style={{ color: s.color }}>{s.label}</p>
                                    </div>
                                );
                            })()}
                            {!formData.password && <p className="text-xs text-gray-600 mt-1">{t('account.min8')}</p>}
                        </div>

                        <div>
                            <label htmlFor="confirmPassword" className="block text-sm text-gray-400 mb-2">
                                {t('account.confirmPassword')}
                            </label>
                            <div className="relative">
                                <input
                                    id="confirmPassword"
                                    name="confirmPassword"
                                    type={showConfirm ? 'text' : 'password'}
                                    value={formData.confirmPassword}
                                    onChange={(e) => setFormData({ ...formData, confirmPassword: e.target.value })}
                                    className={`w-full bg-[#1a1a1a] border rounded px-3 py-2 pr-10 text-white focus:outline-none focus:border-blue-500 ${
                                        formData.confirmPassword && formData.confirmPassword !== formData.password
                                            ? 'border-red-600' : 'border-gray-700'
                                    }`}
                                    required
                                    disabled={isLoading}
                                />
                                <button type="button" onClick={() => setShowConfirm(v => !v)}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300" tabIndex={-1}>
                                    {showConfirm ? <EyeOff size={16}/> : <Eye size={16}/>}
                                </button>
                            </div>
                            {formData.confirmPassword && formData.confirmPassword !== formData.password && (
                                <p className="text-xs text-red-400 mt-1">{t('account.passwordMismatch')}</p>
                            )}
                            {formData.confirmPassword && formData.confirmPassword === formData.password && (
                                <p className="text-xs text-green-500 mt-1">{t('account.passwordsMatch')}</p>
                            )}
                        </div>

                        <div className="flex gap-3 pt-2">
                            <button
                                type="button"
                                onClick={onClose}
                                className="flex-1 px-4 py-2 bg-[#1a1a1a] border border-gray-700 rounded text-gray-300 hover:bg-[#252525] transition-colors disabled:opacity-50"
                                disabled={isLoading}
                            >
                                {t('common.cancel')}
                            </button>
                            <button
                                type="submit"
                                disabled={isLoading}
                                className="flex-1 px-4 py-2 bg-blue-600 hover:bg-blue-700 rounded text-white font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {isLoading ? t('account.creating') : t('account.create')}
                            </button>
                        </div>
                    </form>
                )}
            </div>
        </div>
    );
};
