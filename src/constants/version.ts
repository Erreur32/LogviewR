/**
 * Application version constant
 * This file should match package.json version
 */

import { api } from '../api/client';

export const APP_VERSION = '0.17.13';
export const APP_NAME = 'LogviewR';

/**
 * Environment information from server
 */
let environmentInfo: {
  environment: string;
  versionLabel: string;
  containerName: string;
} | null = null;

/**
 * Fetch environment information from server
 */
export const fetchEnvironmentInfo = async (): Promise<void> => {
  try {
    // Authenticated route: the API client adds the session token
    const data = await api.get<{ environment: string; versionLabel: string; containerName: string }>('/api/system/environment');
    if (data.success && data.result) {
      environmentInfo = {
        environment: data.result.environment,
        versionLabel: data.result.versionLabel,
        containerName: data.result.containerName
      };
    }
  } catch (error) {
    // Silently fail - use default version
    console.warn('[Version] Failed to fetch environment info:', error);
  }
};

/**
 * Get the formatted version string with 'v' prefix
 * Uses server environment info if available, otherwise falls back to local version
 */
export const getVersionString = (): string => {
  if (environmentInfo?.versionLabel) {
    return environmentInfo.versionLabel;
  }
  return `v${APP_VERSION}`;
};

/**
 * Get container name from server
 */
export const getContainerName = (): string => {
  return environmentInfo?.containerName || APP_NAME;
};

