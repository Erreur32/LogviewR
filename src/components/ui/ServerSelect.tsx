/**
 * Choice of the web server whose logs are shown. Nothing is displayed when the plugin has only one
 * on this machine.
 */

import React from 'react';
import { useTranslation } from 'react-i18next';
import { Globe } from 'lucide-react';
import { currentServerPath, LOCAL_MACHINE_ID, useMachinesStore } from '../../stores/machinesStore';

interface ServerSelectProps {
    pluginId: string;
    /** Called once the choice is kept, with the machine of the server */
    onChange: (machineId: string) => void;
    className?: string;
}

export const ServerSelect: React.FC<ServerSelectProps> = ({ pluginId, onChange, className }) => {
    const { t } = useTranslation();
    const { servers, chosenServers, chooseServer, localName } = useMachinesStore();
    const current = currentServerPath(servers, pluginId, chosenServers[pluginId]);
    if (!current) return null;
    return (
        <label className="flex items-center gap-2" title={t('servers.selectHelp')}>
            <Globe size={16} className="text-cyan-400 flex-shrink-0" aria-hidden />
            <select
                value={current}
                onChange={(e) => {
                    chooseServer(pluginId, e.target.value);
                    onChange(LOCAL_MACHINE_ID);
                }}
                aria-label={t('servers.select')}
                className={className}
            >
                {servers[pluginId].map((server) => <option key={server.path} value={server.path}>{server.name || localName || t('machines.local')}</option>)}
            </select>
        </label>
    );
};
