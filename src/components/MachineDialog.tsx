/**
 * Administration > Machines: window to add a machine, or to change one (name, access, removal).
 */

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Ban, KeyRound, Server, Trash2, X } from 'lucide-react';
import { api } from '../api/client';
import { APP_VERSION } from '../constants/version';
import { FIELD_CLASS, SettingBlock, SettingsModal } from './settings/SettingsUi';
import { CopyBlock } from './ui/CopyBlock';

const RELEASES = 'https://github.com/Erreur32/LogviewR/releases/download';
/** Same rule as the installer */
const FOLDER_RE = /^(?:host-system|nginx|apache|npm):(?:\/[\w.@+-]+)+$/;
const KNOWN_ERRORS: Record<string, string> = { INVALID_NAME: 'invalidName', NAME_TAKEN: 'nameTaken' };

const BUTTON = 'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm disabled:opacity-40 disabled:cursor-not-allowed';
const PRIMARY = `${BUTTON} bg-emerald-600 hover:bg-emerald-500 text-white`;
const SECONDARY = `${BUTTON} border lv-border text-gray-200 hover:bg-theme-tertiary`;
const DANGER = `${BUTTON} border border-red-500/40 text-red-300 hover:bg-red-500/15`;

export interface MachineDetails {
    id: string;
    name: string;
    status: 'active' | 'waiting' | 'revoked';
    lastSeenAt: number | null;
    /** Null: nothing sent yet, or an agent too old to tell */
    agentVersion: string | null;
    updateAskedAt: number | null;
    logs: number;
    bytes: number;
}

export interface Overview {
    certificate: string | null;
    installerSha256: string;
    machines: MachineDetails[];
}

type Answer = { ok: boolean; error?: string; code?: string; machineId?: string };

const linesOf = (text: string): string[] => text.split('\n').map((line) => line.trim()).filter(Boolean);

/** The installer runs as root: it is checked against the hash LogviewR holds, GitHub alone is not trusted */
const checkedInstaller = (sha256: string): string => `cd "$(mktemp -d)" && curl -fsSLO ${RELEASES}/v${APP_VERSION}/install-agent.sh && \\\n`
    + `echo "${sha256}  install-agent.sh" | sha256sum -c && \\\n`
    + `sh install-agent.sh --version ${APP_VERSION}`;

function installCommand(address: string, { certificate, installerSha256 }: Overview, folders: string[]): string {
    const options = folders.map((folder) => ` \\\n  --folder ${folder}`).join('');
    return `${checkedInstaller(installerSha256)} --server https://${address}:7501 --certificate ${certificate}${options}`;
}

/** The two things to copy: the command first, then the code it asks for. */
const InstallSteps: React.FC<{ overview: Overview; code: string }> = ({ overview, code }) => {
    const { t } = useTranslation();
    const [address, setAddress] = useState(globalThis.location.hostname);
    const [folders, setFolders] = useState('');
    const lines = linesOf(folders);
    const wrong = lines.find((line) => !FOLDER_RE.test(line));
    return (
        <>
            <SettingBlock label={t('machines.admin.address')} help={t('machines.admin.addressHelp')}>
                <input className={`${FIELD_CLASS} w-full`} value={address} onChange={(e) => setAddress(e.target.value.trim())} aria-label={t('machines.admin.address')} />
            </SettingBlock>
            <SettingBlock label={t('machines.admin.folders')} help={t('machines.admin.foldersHelp')}>
                <textarea className={`${FIELD_CLASS} w-full font-mono`} rows={2} value={folders} onChange={(e) => setFolders(e.target.value)} placeholder="npm:/home/docker/nginx_proxy/data/logs" aria-label={t('machines.admin.folders')} />
                {wrong && <p role="alert" className="text-xs text-red-400 mt-1">{t('machines.admin.foldersWrong', { line: wrong })}</p>}
            </SettingBlock>
            <SettingBlock label={t('machines.admin.command')}><CopyBlock text={installCommand(address, overview, wrong ? [] : lines)} /></SettingBlock>
            <SettingBlock label={t('machines.admin.code')} help={t('machines.admin.codeHelp')}><CopyBlock text={code} /></SettingBlock>
        </>
    );
};

interface MachineDialogProps {
    /** Undefined: a machine to add */
    machine?: MachineDetails;
    overview: Overview;
    onClose: () => void;
    /** Reads the list again; with an id, goes on with that machine */
    onChanged: (id?: string) => Promise<void>;
}

export const MachineDialog: React.FC<MachineDialogProps> = ({ machine, overview, onClose, onChanged }) => {
    const { t } = useTranslation();
    const [name, setName] = useState(machine?.name ?? '');
    const [code, setCode] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const typed = name.trim();
    const title = machine ? t('machines.admin.edit', { name: machine.name }) : t('machines.admin.add');

    const act = async (request: Promise<{ success: boolean; result?: Answer }>): Promise<Answer | null> => {
        setBusy(true);
        setError('');
        const result = (await request.catch(() => null))?.result;
        setBusy(false);
        if (result?.ok) return result;
        setError(t(`machines.admin.${KNOWN_ERRORS[result?.error ?? ''] ?? 'failed'}`));
        return null;
    };
    const confirmed = (key: string): boolean => globalThis.confirm(t(`machines.admin.${key}`, { name: machine?.name }));

    const makeCode = async (machineName: string) => {
        const result = await act(api.post<Answer>('/api/machines/code', { name: machineName }));
        if (!result?.code) return;
        await onChanged(result.machineId); // first: the machine read before was still allowed
        setCode(result.code);
    };
    const submitName = async () => {
        if (!machine) {
            // A known name would stop the access of that machine
            if (overview.machines.some((known) => known.name === typed)) setError(t('machines.admin.nameTaken'));
            else await makeCode(typed);
        } else if (await act(api.put<Answer>(`/api/machines/${machine.id}`, { name: typed }))) {
            await onChanged();
        }
    };
    const renew = () => { if (machine && (machine.status !== 'active' || confirmed('newCodeConfirm'))) void makeCode(machine.name); };
    const revoke = async () => {
        if (!machine || !confirmed('revokeConfirm') || !await act(api.post<Answer>(`/api/machines/${machine.id}/revoke`))) return;
        setCode('');
        await onChanged();
    };
    const remove = async () => {
        if (!machine || !confirmed('deleteConfirm') || !await act(api.delete<Answer>(`/api/machines/${machine.id}`))) return;
        await onChanged();
        onClose();
    };

    return (
        <SettingsModal label={title} onClose={onClose} narrow>
            <div className="flex items-center gap-3 pb-3 border-b lv-border">
                <span className="p-2 rounded-lg bg-cyan-500/15 text-cyan-400"><Server size={18} /></span>
                <h3 className="flex-1 min-w-0 truncate text-sm font-semibold text-white">{title}</h3>
                <button type="button" onClick={onClose} className="p-1.5 rounded hover:bg-theme-tertiary text-theme-secondary" aria-label={t('machines.admin.close')} title={t('machines.admin.close')}><X size={16} /></button>
            </div>
            {error && <p role="alert" className="mt-3 text-sm text-red-400">{error}</p>}
            <div className="divide-y lv-divide">
                <SettingBlock label={t('machines.admin.name')} help={t('machines.admin.addHelp')}>
                    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void submitName(); }}>
                        <input className={`${FIELD_CLASS} flex-1 min-w-0`} value={name} maxLength={40} autoFocus={!machine} onChange={(e) => setName(e.target.value)} placeholder={t('machines.admin.namePlaceholder')} aria-label={t('machines.admin.name')} />
                        <button type="submit" disabled={busy || !typed || typed === machine?.name} className={PRIMARY}>{t(machine ? 'machines.admin.rename' : 'machines.admin.create')}</button>
                    </form>
                </SettingBlock>
                {machine && !code && (
                    <SettingBlock label={t('machines.admin.access', { status: t(`machines.admin.statuses.${machine.status}`) })} help={t(machine.status === 'active' ? 'machines.admin.newCodeHelp' : 'machines.admin.firstCodeHelp')}>
                        <button type="button" onClick={renew} disabled={busy} className={machine.status === 'active' ? SECONDARY : PRIMARY}><KeyRound size={14} />{t('machines.admin.create')}</button>
                    </SettingBlock>
                )}
                {machine?.status === 'active' && !code && (
                    <SettingBlock label={t('machines.admin.update')} help={t('machines.admin.updateHelp')}>
                        <CopyBlock text={`${checkedInstaller(overview.installerSha256)} --upgrade`} />
                    </SettingBlock>
                )}
                {machine && code && machine.status === 'active' && <p className="py-4 text-sm text-emerald-300">{t('machines.admin.enrolled')}</p>}
                {machine && code && machine.status !== 'active' && <InstallSteps overview={overview} code={code} />}
                {machine && (
                    <div className="flex flex-wrap justify-between gap-2 pt-4">
                        <div className="flex flex-wrap gap-2">
                            <button type="button" onClick={() => void revoke()} disabled={busy || machine.status === 'revoked'} className={SECONDARY}><Ban size={14} />{t('machines.admin.revoke')}</button>
                            <button type="button" onClick={() => void remove()} disabled={busy} className={DANGER}><Trash2 size={14} />{t('machines.admin.delete')}</button>
                        </div>
                        <button type="button" onClick={onClose} className={SECONDARY}>{t('machines.admin.close')}</button>
                    </div>
                )}
            </div>
        </SettingsModal>
    );
};
