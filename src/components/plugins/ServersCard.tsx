/**
 * Plugin settings: web servers whose logs are read. Those of this machine are set here (a name and
 * a folder); the machines with an agent are only listed, their folders are set on them.
 */

import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Pencil, Plus, Server, Trash2 } from 'lucide-react';
import { machinesWith, useMachinesStore, type LocalServer } from '../../stores/machinesStore';
import type { LogAccessStatus } from '../../utils/logAccess';
import { PathAccessBadge } from '../log-viewer/PathAccessBadge';
import { FIELD_CLASS, SettingBlock, SettingsCard } from '../settings/SettingsUi';
import { SMALL_BUTTON } from './PluginPanelUi';

/** Same limits as the server (services/localServers.ts) */
const MAX_EXTRA_SERVERS = 20;
const MAX_NAME_LENGTH = 60;

const ROW_CLASS = 'flex flex-wrap items-center gap-2 px-2.5 py-2 rounded-lg border lv-border lv-inset';
const withoutEndSlash = (folder: string): string => folder.trim().replace(/(.)\/$/, '$1');
export const sameFolder = (a: string, b: string): boolean => withoutEndSlash(a) === withoutEndSlash(b);

/** Why a server cannot be saved: key of its message */
export function serverProblem({ name, path }: LocalServer, otherPaths: string[]): 'nameNeeded' | 'pathWrong' | 'pathUsed' | null {
    if (!name) return 'nameNeeded';
    if (!path.startsWith('/') || path === '/' || path.split('/').includes('..')) return 'pathWrong';
    return otherPaths.some((other) => sameFolder(other, path)) ? 'pathUsed' : null;
}

interface ServerFormProps {
    initial: LocalServer;
    /** The folder of the first server is the logs folder set above */
    isMain: boolean;
    otherPaths: string[];
    onSave: (server: LocalServer) => void;
    onCancel: () => void;
}

const ServerForm: React.FC<ServerFormProps> = ({ initial, isMain, otherPaths, onSave, onCancel }) => {
    const { t } = useTranslation();
    const [name, setName] = useState(initial.name);
    const [folder, setFolder] = useState(initial.path);
    const [problem, setProblem] = useState<string | null>(null);
    const nameRef = useRef<HTMLInputElement>(null);
    useEffect(() => { nameRef.current?.focus(); }, []);
    const submit = () => {
        const server = { name: name.trim(), path: folder.trim() };
        const found = isMain ? null : serverProblem(server, otherPaths);
        setProblem(found);
        if (!found) onSave(server);
    };
    // Not a <form>: the settings panel is one already
    const onKeyDown = (e: React.KeyboardEvent) => {
        if (e.key !== 'Enter' && e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Enter') submit();
        else onCancel();
    };
    return (
        <div className={ROW_CLASS}>
            <input ref={nameRef} className={`w-40 ${FIELD_CLASS}`} value={name} maxLength={MAX_NAME_LENGTH} onChange={(e) => setName(e.target.value)} onKeyDown={onKeyDown} placeholder={t('servers.namePlaceholder')} aria-label={t('servers.name')} />
            <input className={`flex-1 min-w-[12rem] font-mono ${FIELD_CLASS}`} value={folder} disabled={isMain} maxLength={1024} onChange={(e) => setFolder(e.target.value)} onKeyDown={onKeyDown} placeholder="/srv/shop/logs" aria-label={t('servers.folder')} />
            <button type="button" onClick={submit} className={`${SMALL_BUTTON} !border-emerald-500/40 !text-emerald-300`}>{t('servers.save')}</button>
            <button type="button" onClick={onCancel} className={SMALL_BUTTON}>{t('servers.cancel')}</button>
            {problem && <p role="alert" className="w-full text-xs text-red-400">{t(`servers.${problem}`)}</p>}
        </div>
    );
};

interface ServersCardProps {
    pluginId: string;
    pluginName: string;
    /** The first one is the logs folder of the plugin, its name may be empty */
    servers: LocalServer[];
    access: Record<string, LogAccessStatus>;
    onChange: (servers: LocalServer[]) => void;
}

export const ServersCard: React.FC<ServersCardProps> = ({ pluginId, pluginName, servers, access, onChange }) => {
    const { t } = useTranslation();
    const { machines, localName, services, load, loadServices } = useMachinesStore();
    useEffect(() => { void load(); void loadServices(); }, [load, loadServices]);
    /** Position of the server being changed; servers.length for a new one */
    const [edited, setEdited] = useState<number | null>(null);

    const formFor = (index: number, initial: LocalServer) => (
        <ServerForm
            key={index}
            initial={initial}
            isMain={index === 0}
            otherPaths={servers.filter((_, i) => i !== index).map((server) => server.path)}
            onCancel={() => setEdited(null)}
            onSave={(server) => {
                onChange(index === servers.length ? [...servers, server] : servers.map((known, i) => (i === index ? server : known)));
                setEdited(null);
            }}
        />
    );
    const agents = machinesWith(services, machines, pluginId);

    return (
        <SettingsCard icon={Server} color="bg-emerald-500/15 text-emerald-400" title={t('servers.title')} description={t('servers.description', { name: pluginName })}>
            <SettingBlock label={t('servers.here')} help={t('servers.hereHelp')}>
                <div className="space-y-2">
                    {servers.map((server, i) => edited === i ? formFor(i, server) : (
                        <div key={server.path} className={ROW_CLASS}>
                            <span className="text-sm text-gray-100">{server.name || localName || t('machines.local')}</span>
                            <code className="flex-1 min-w-0 break-all text-xs text-gray-400">{server.path}</code>
                            <PathAccessBadge status={access[server.path]} short />
                            <button type="button" onClick={() => setEdited(i)} className={SMALL_BUTTON}><Pencil size={12} />{t(i === 0 ? 'servers.rename' : 'servers.edit')}</button>
                            {i > 0 && <button type="button" onClick={() => { onChange(servers.filter((_, k) => k !== i)); setEdited(null); }} title={t('servers.removeHelp')} className={SMALL_BUTTON}><Trash2 size={12} />{t('servers.remove')}</button>}
                        </div>
                    ))}
                    {edited === servers.length && formFor(servers.length, { name: '', path: '' })}
                    {edited === null && servers.length <= MAX_EXTRA_SERVERS && (
                        <button type="button" onClick={() => setEdited(servers.length)} className={SMALL_BUTTON}><Plus size={12} />{t('servers.add')}</button>
                    )}
                </div>
            </SettingBlock>
            {agents.length > 0 && (
                <SettingBlock label={t('servers.agents')} help={t('servers.agentsHelp')}>
                    <div className="flex flex-wrap items-center gap-2">
                        {agents.map((machine) => <span key={machine.id} className="px-2.5 py-1 rounded-lg border lv-border lv-inset text-sm text-gray-200">{machine.name}</span>)}
                        <Link to="/settings/machines" className="text-xs text-cyan-400 hover:underline">{t('servers.agentsLink')}</Link>
                    </div>
                </SettingBlock>
            )}
        </SettingsCard>
    );
};
