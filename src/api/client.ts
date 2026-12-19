import i18n from '../i18n';
import type { ApiResponse } from '../types/api';

/** Sanitize external data before logging to prevent log injection */
function sanitizeForLog(input: unknown, maxLen = 200): string {
  const str = typeof input === 'string' ? input : String(input ?? '');
  return str.slice(0, maxLen).replaceAll(/[\n\r\t]/g, ' ');
}

/** Text of an error the server names by its code, in the language of the interface */
function serverErrorText(error?: ApiResponse<unknown>['error']): string | undefined {
  const key = `serverErrors.${error?.code}`;
  return error?.code && i18n.exists(key) ? i18n.t(key, error.params) : undefined;
}

class ApiClient {
  private baseUrl: string;

  constructor(baseUrl = '') {
    this.baseUrl = baseUrl;
  }

  private async request<T>(
    method: string,
    endpoint: string,
    body?: unknown,
    init?: RequestInit
  ): Promise<ApiResponse<T>> {
    const url = `${this.baseUrl}${endpoint}`;

    // Get JWT token from localStorage for user authentication
    let token: string | null = null;
    if (typeof window !== 'undefined') {
      token = localStorage.getItem('dashboard_user_token');
    }

    const options: RequestInit = {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: body ? JSON.stringify(body) : undefined,
      ...init
    };

    try {
      // Log request for debugging (only in development)
      if (import.meta.env.DEV) {
        // console.log(`[API] ${method} ${url}`, { body: body ? JSON.stringify(body).substring(0, 100) : 'none', hasToken: !!token }); // Debug only
      }

      const response = await fetch(url, options);
      
      // Check if response is JSON before parsing
      const contentType = response.headers.get('content-type');
      let data: any;
      
      if (contentType && contentType.includes('application/json')) {
        data = await response.json();
      } else {
        // If not JSON, read as text for error details
        const text = await response.text();
        // Only log non-JSON responses in development
        if (import.meta.env.DEV) {
          console.error(`[API] Non-JSON response from ${method} ${url}:`, sanitizeForLog(text));
        }
        return {
          success: false,
          error: {
            code: 'INVALID_RESPONSE',
            message: i18n.t('apiErrors.invalidAnswer', { status: `${response.status} ${response.statusText}` })
          }
        };
      }

      // Check for authentication errors
      if (data && !data.success && data.error_code === 'auth_required') {
        console.warn(`[API] Auth required for ${method} ${endpoint}: session expired`);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('auth:session-expired'));
        }
        return {
          success: false,
          error: {
            code: 'AUTH_REQUIRED',
            message: i18n.t('apiErrors.sessionExpired')
          }
        };
      }

      // Check for deprecated API error
      if (data && !data.success && data.error_code === 'deprecated') {
        console.warn(`[API] Deprecated API for ${method} ${endpoint}: ${sanitizeForLog(data.msg)}`);

        return {
          success: false,
          error: {
            code: 'DEPRECATED',
            message: data.msg || i18n.t('apiErrors.deprecated')
          }
        };
      }

      // Handle network errors (no response, timeout, etc.)
      if (!response.ok) {
        // Log error details in development
        if (import.meta.env.DEV) {
          console.error(`[API] ${method} ${url} failed:`, {
            status: response.status,
            statusText: response.statusText,
            data: data
          });
        }
        
        const known = serverErrorText(data?.error);

        // Network error (no connection, timeout, etc.)
        if (response.status === 0 || response.status >= 500) {
          return {
            success: false,
            error: {
              code: known ? data.error.code : 'NETWORK_ERROR',
              message: known ?? i18n.t('apiErrors.unreachable')
            }
          };
        }
        
        // Client error (400, 401, 403, 404, etc.)
        if (response.status >= 400 && response.status < 500) {
          // Special handling for 401 (Unauthorized) - authentication errors
          if (response.status === 401) {
            const errorMessage = known || data?.error?.message || data?.msg || 'Invalid credentials';
            // Dispatch session-expired only for protected routes, not the login endpoint itself
            if (typeof window !== 'undefined' && !endpoint.includes('/api/users/login')) {
              window.dispatchEvent(new CustomEvent('auth:session-expired'));
            }
            return {
              success: false,
              error: {
                code: 'UNAUTHORIZED',
                message: errorMessage
              }
            };
          }
          
          return {
            success: false,
            error: {
              code: 'CLIENT_ERROR',
              message: known || data?.error?.message || data?.msg || i18n.t('apiErrors.http', { status: `${response.status} ${response.statusText}` })
            }
          };
        }
        
        // Fallback for other errors
        return {
          success: false,
          error: {
            code: data?.error?.code || data?.error_code || 'HTTP_ERROR',
            message: data?.error?.message || data?.msg || i18n.t('apiErrors.http', { status: `${response.status} ${response.statusText}` })
          }
        };
      }

      return data as ApiResponse<T>;
    } catch (error: any) {
      // In development, suppress connection refused errors - they are normal when backend is not started
      const errorMessage = error?.message || String(error || '');
      const isConnectionRefused = 
        errorMessage.includes('ECONNREFUSED') ||
        errorMessage.includes('Failed to fetch') ||
        errorMessage.includes('ERR_CONNECTION_REFUSED') ||
        errorMessage.includes('NetworkError') ||
        (error instanceof TypeError && (errorMessage.includes('fetch') || errorMessage.includes('network')));
      
      // Only log errors that are not connection refused, or log connection refused only once
      if (!isConnectionRefused) {
        console.error(`[API] ${method} ${endpoint} failed:`, error);
      } else if (import.meta.env.DEV) {
        // In dev mode, silently handle connection refused - backend might not be started yet
        // Only log once per session to avoid spam
        const logKey = 'connection_refused_logged';
        if (!(window as any)[logKey]) {
          console.warn(`[API] Backend not available - is the server running? (${method} ${endpoint})`);
          (window as any)[logKey] = true;
        }
      }
      
      // Provide more detailed error messages
      let userErrorMessage = i18n.t('apiErrors.network');
      let errorCode = 'NETWORK_ERROR';
      let isTemporary = false;
      
      if (isConnectionRefused) {
        // Backend is not available (restarting, not started, etc.)
        errorCode = 'CONNECTION_REFUSED';
        userErrorMessage = i18n.t('apiErrors.reconnecting');
        isTemporary = true;
      } else if (error instanceof TypeError && errorMessage.includes('fetch')) {
        userErrorMessage = i18n.t('apiErrors.notStarted');
        isTemporary = true;
      } else if (error instanceof Error) {
        userErrorMessage = errorMessage;
        
        // Handle socket errors specifically
        if (errorMessage.includes('socket') || errorMessage.includes('ended') || errorMessage.includes('ECONNRESET')) {
          errorCode = 'SOCKET_ERROR';
          userErrorMessage = i18n.t('apiErrors.interrupted');
          isTemporary = true;
        } else if (errorMessage.includes('timeout') || errorMessage.includes('TIMEOUT')) {
          errorCode = 'TIMEOUT_ERROR';
          userErrorMessage = i18n.t('apiErrors.timeout');
          isTemporary = true;
        } else if (errorMessage.includes('aborted') || errorMessage.includes('ABORTED')) {
          errorCode = 'ABORTED_ERROR';
          userErrorMessage = i18n.t('apiErrors.aborted');
        }
      }
      
      return {
        success: false,
        error: {
          code: errorCode,
          message: userErrorMessage,
          temporary: isTemporary
        }
      };
    }
  }

  async get<T>(endpoint: string, init?: RequestInit): Promise<ApiResponse<T>> {
    return this.request<T>('GET', endpoint, undefined, init);
  }

  async post<T>(endpoint: string, body?: unknown): Promise<ApiResponse<T>> {
    return this.request<T>('POST', endpoint, body);
  }

  async put<T>(endpoint: string, body?: unknown): Promise<ApiResponse<T>> {
    return this.request<T>('PUT', endpoint, body);
  }

  async delete<T>(endpoint: string): Promise<ApiResponse<T>> {
    return this.request<T>('DELETE', endpoint);
  }
}

export const api = new ApiClient();