/**
 * User authentication store
 * 
 * Handles user login/logout and JWT token management
 * This is separate from the Freebox auth store
 */

import i18n from '../i18n';
import { create } from 'zustand';
import { api } from '../api/client';
import type { ApiResponse } from '../types/api';
import { useFavoritesStore } from './favoritesStore';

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
    token?: string;
    user?: User;
    challenge?: string;
}

interface UserAuthState {
    // State
    user: User | null;
    token: string | null;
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
    getToken: () => string | null;
    /** Replace the stored token (the server issues a new one after a password change) */
    setToken: (token: string) => void;
    clearError: () => void;
}

// Store token in localStorage
const TOKEN_KEY = 'dashboard_user_token';

const getStoredToken = (): string | null => {
    if (typeof window === 'undefined') return null;
    return localStorage.getItem(TOKEN_KEY);
};

const setStoredToken = (token: string | null): void => {
    if (typeof window === 'undefined') return;
    if (token) {
        localStorage.setItem(TOKEN_KEY, token);
    } else {
        localStorage.removeItem(TOKEN_KEY);
    }
};

export const useUserAuthStore = create<UserAuthState>((set, get) => ({
    user: null,
    token: getStoredToken(),
    isAuthenticated: false,
    isLoading: false,
    error: null,
    challenge: null,

    login: async (username: string, password: string) => {
        set({ isLoading: true, error: null });

        try {
            const response = await api.post<LoginResponse>('/api/users/login', {
                username,
                password
            });

            if (response.success && response.result?.challenge) {
                set({ challenge: response.result.challenge, isLoading: false });
                return false;
            }
            const { token, user } = response.result ?? {};
            if (response.success && token && user) {
                setStoredToken(token);
                set({
                    token,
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
        const response = await api.post<LoginResponse>('/api/users/login/code', { challenge: get().challenge, code });
        const { token, user } = response.result ?? {};
        if (response.success && token && user) {
            setStoredToken(token);
            set({ token, user, isAuthenticated: true, isLoading: false, challenge: null });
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
        // Revoke the token server-side (best effort): clearing localStorage alone leaves a
        // copied token valid until it expires. The request reads the token synchronously,
        // before it is cleared below.
        if (getStoredToken()) {
            api.post('/api/users/logout').catch(() => { /* offline or already invalid */ });
        }
        setStoredToken(null);
        // Favorites belong to the account: never show them to the next one
        useFavoritesStore.getState().reset();
        set({
            user: null,
            token: null,
            isAuthenticated: false,
            error: null
        });
    },

    checkAuth: async () => {
        const token = get().token || getStoredToken();
        if (!token) {
            set({ isAuthenticated: false, user: null });
            return;
        }

        set({ isLoading: true });

        try {
            const response = await api.get<User>('/api/users/me');
            if (response.success && response.result) {
                set({
                    user: response.result,
                    isAuthenticated: true,
                    isLoading: false,
                    error: null
                });
            } else {
                // Token invalid, clear it
                setStoredToken(null);
                set({
                    token: null,
                    user: null,
                    isAuthenticated: false,
                    isLoading: false
                });
            }
        } catch (error) {
            setStoredToken(null);
            set({
                token: null,
                user: null,
                isAuthenticated: false,
                isLoading: false
            });
        }
    },

    getToken: () => {
        return get().token || getStoredToken();
    },

    setToken: (token: string) => {
        setStoredToken(token);
        set({ token });
    },

    clearError: () => {
        set({ error: null });
    }
}));

