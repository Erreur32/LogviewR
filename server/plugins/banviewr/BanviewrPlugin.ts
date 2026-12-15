/**
 * BanviewR plugin (read-only fail2ban source)
 *
 * Replaced the built-in Fail2ban plugin (removed in v0.18.17): fail2ban is read from a BanviewR instance over its API
 * (GET only, `read` token). The address and token live in app_config (`banviewr_config`) and are
 * edited through /api/banviewr/config: plugin settings are sent to the browser by GET /api/plugins,
 * the token must never be. On/off is the plugin row, like every other plugin.
 */

import { BasePlugin } from '../base/BasePlugin.js';
import type { PluginStats } from '../base/PluginInterface.js';
import {
    BANVIEWR_PLUGIN_ID,
    clearBanviewrCache,
    getBanviewrConfig,
    testBanviewrConnection,
} from '../../services/banviewrClient.js';

export class BanviewrPlugin extends BasePlugin {
    constructor() {
        super(BANVIEWR_PLUGIN_ID, 'BanviewR', '1.0.0');
    }

    /** Read from the store each time: /api/banviewr/config can switch it without a re-init */
    isEnabled(): boolean {
        return getBanviewrConfig().enabled;
    }

    /** Usable once an address and a token are set */
    isConfigured(): boolean {
        const config = getBanviewrConfig();
        return config.url !== '' && config.token !== '';
    }

    async stop(): Promise<void> {
        clearBanviewrCache();
    }

    async getStats(): Promise<PluginStats> {
        return {};
    }

    /** Works before the plugin is enabled, so the switch can check the connection first */
    async testConnection(): Promise<boolean> {
        const result = await testBanviewrConnection(getBanviewrConfig());
        if (!result.ok) throw new Error(result.code ? `${result.code}: ${result.error ?? ''}` : (result.error ?? 'BanviewR test failed'));
        return true;
    }
}
