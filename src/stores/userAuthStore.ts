/**
 * User authentication store
 * 
 * Handles user login/logout. The session itself is in a cookie that no script can read.
 * This is separate from the Freebox auth store
 */

import i18n from '../i18n';
import { create } from 'zustand';
import { api } from '../api/client';
import type { ApiResponse } from '../types/api';
import { useFavoritesStore } from './favoritesStore';
import { useNotificationStore } from './notificationStore';

export interface User {
    id: number;
    username: string;
    email: string;
    role: 'admin' | 'user' | 'viewer';
    enabled: boolean;
    createdAt: string;
    lastLogin?: string;
    lastLoginIp?: string;
    avatar?: string;
    /** Two-factor sign-in is on */
    totp?: boolean;
}

/** Signed in, or with two-factor a challenge to send back with the code */
interface LoginResponse {
    user?: User;
    challenge?: string;
}

interface UserAuthState {
    // State
    user: User | null;
    isAuthenticated: boolean;
    isLoading: boolean;
    error: string | null;
    /** The password was right, the two-factor code is awaited */
    challenge: string | null;

    // Actions
    login: (username: string, password: string) => Promise<boolean>;
    /** Second step of the sign-in: code from the app or recovery code */
    verifyCode: (code: string) => Promise<boolean>;
    cancelCode: () => void;
    logout: () => void;
    checkAuth: () => Promise<void>;
    clearError: () => void;
}

/** Says only that this browser signed in: without it, every visit of the login screen would ask the server in vain */
const SIGNED_IN_KEY = 'logviewr_signed_in';

export const wasSignedIn = (): boolean => localStorage.getItem(SIGNED_IN_KEY) !== null;

const rememberSignedIn = (signedIn: boolean): void => {
    if (signedIn) localStorage.setItem(SIGNED_IN_KEY, '1');
    else localStorage.removeItem(SIGNED_IN_KEY);
};

/** Until v0.24.1 the session was a token kept here, where any script could copy it: ended on the server, then forgotten */
const endOldSession = (): void => {
    const token = localStorage.getItem('dashboard_user_token');
    if (!token) return;
    localStorage.removeItem('dashboard_user_token');
    fetch('/api/users/logout', { method: 'POST', headers: { Authorization: `Bearer ${token}` } }).catch(() => { /* ends when it expires */ });
};

/** This browser shows nothing of the account any more */
const signedOut = (set: (state: Partial<UserAuthState>) => void): void => {
    rememberSignedIn(false);
    // Favorites belong to the account: never show them to the next one
    useFavoritesStore.getState().reset();
    set({ user: null, isAuthenticated: false, error: null });
};

export const useUserAuthStore = create<UserAuthState>((set, get) => ({
    user: null,
    isAuthenticated: false,
    isLoading: false,
    error: null,
    challenge: null,

    login: async (username: string, password: string) => {
        set({ isLoading: true, error: null });

        try {
            const response = await api.post<LoginResponse>('/api/users/login', {
                username,
                password,
                session: 'cookie'
            });

            if (response.success && response.result?.challenge) {
                set({ challenge: response.result.challenge, isLoading: false });
                return false;
            }
            const user = response.result?.user;
            if (response.success && user) {
                rememberSignedIn(true);
                set({
                    user,
                    isAuthenticated: true,
                    isLoading: false,
                    error: null
                });
                return true;
            } else {
                // Check if it's an authentication error (401 or invalid credentials)
                const errorCode = response.error?.code || '';
                const errorMessage = response.error?.message || '';
                const isAuthError = 
                    errorCode === 'UNAUTHORIZED' ||
                    errorCode === 'INVALID_CREDENTIALS' ||
                    errorMessage.toLowerCase().includes('invalid credentials') ||
                    errorMessage.toLowerCase().includes('incorrect') ||
                    errorMessage.toLowerCase().includes('mauvais') ||
                    errorMessage.toLowerCase().includes('incorrect') ||
                    errorMessage.toLowerCase().includes('credentials');
                
                set({
                    isLoading: false,
                    error: isAuthError 
                        ? i18n.t('apiErrors.badLogin')
                        : (response.error?.message || i18n.t('apiErrors.login'))
                });
                return false;
            }
        } catch (error: any) {
            // Check if the error is actually an API response with error code
            // Sometimes the API client returns errors in the error object
            const errorCode = error?.error?.code || error?.code || '';
            const errorMessage = error?.error?.message || error?.message || String(error || '');
            
            // Check if it's an authentication error from the API response
            // The API client returns UNAUTHORIZED code for 401 errors
            const isAuthError = 
                errorCode === 'UNAUTHORIZED' ||
                errorCode === 'INVALID_CREDENTIALS' ||
                errorMessage.toLowerCase().includes('invalid credentials') ||
                errorMessage.toLowerCase().includes('incorrect') ||
                errorMessage.toLowerCase().includes('credentials');
            
            // Check if it's a network error (only if not an auth error)
            const isNetworkError = !isAuthError && (
                errorCode === 'NETWORK_ERROR' ||
                errorCode === 'CONNECTION_REFUSED' ||
                errorMessage.includes('network') ||
                errorMessage.includes('ECONNREFUSED') ||
                errorMessage.includes('Failed to fetch') ||
                errorMessage.includes('CONNECTION_REFUSED') ||
                errorMessage.includes('NETWORK_ERROR')
            );
            
            set({
                isLoading: false,
                error: isAuthError 
                    ? i18n.t('apiErrors.badLogin')
                    : (isNetworkError 
                        ? i18n.t('apiErrors.unreachable')
                        : (error instanceof Error ? error.message : i18n.t('apiErrors.login')))
            });
            return false;
        }
    },

    verifyCode: async (code: string) => {
        set({ isLoading: true, error: null });
        const response = await api.post<LoginResponse>('/api/users/login/code', { challenge: get().challenge, code, session: 'cookie' });
        const user = response.result?.user;
        if (response.success && user) {
            rememberSignedIn(true);
            set({ user, isAuthenticated: true, isLoading: false, challenge: null });
            return true;
        }
        set({
            isLoading: false,
            error: response.error?.message || i18n.t('apiErrors.login'),
            // Expired, or too many wrong codes: back to the password
            ...(response.error?.code === 'UNAUTHORIZED' ? { challenge: null } : {})
        });
        return false;
    },

    cancelCode: () => set({ challenge: null, error: null }),

    logout: () => {
        // Only the server can end the session and remove its cookie: say so when it could not
        if (get().isAuthenticated) {
            void api.post('/api/users/logout').then((response) => {
                if (response.success || response.error?.code === 'UNAUTHORIZED') return;
                useNotificationStore.getState().addAction(i18n.t('apiErrors.logoutFailed'), false);
            });
        }
        signedOut(set);
    },

    checkAuth: async () => {
        endOldSession();
        if (!wasSignedIn()) {
            set({ isAuthenticated: false, user: null });
            return;
        }

        set({ isLoading: true });
        const response = await api.get<User>('/api/users/me');
        if (response.success && response.result) {
            set({ user: response.result, isAuthenticated: true, isLoading: false, error: null });
            return;
        }
        // A server that restarts does not end the session: the next visit asks again
        if (response.error?.code === 'UNAUTHORIZED') rememberSignedIn(false);
        set({ user: null, isAuthenticated: false, isLoading: false });
    },

    clearError: () => {
        set({ error: null });
    }
}));

