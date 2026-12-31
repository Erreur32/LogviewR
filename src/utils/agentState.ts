/** What is shown of the agent of a machine: does it send its logs, is it up to date. */

/** Without any block for this long, an agent is stopped or cut off: a running system always logs something */
const SILENT_AFTER_S = 60 * 60;

export type AgentState = 'online' | 'silent' | 'neverSeen' | 'waiting' | 'revoked';

export function agentState(machine: { status: 'active' | 'waiting' | 'revoked'; lastSeenAt: number | null }, nowMs = Date.now()): AgentState {
    if (machine.status !== 'active') return machine.status;
    if (machine.lastSeenAt === null) return 'neverSeen';
    return nowMs / 1000 - machine.lastSeenAt > SILENT_AFTER_S ? 'silent' : 'online';
}

/** An agent that sends logs without its version is older than 0.25.4, the first one that tells it */
export function isAgentOutdated(machine: { lastSeenAt: number | null; agentVersion: string | null }, appVersion: string): boolean {
    if (machine.agentVersion === null) return machine.lastSeenAt !== null;
    return machine.agentVersion.localeCompare(appVersion, 'en', { numeric: true }) < 0;
}

/** Longer than an update takes: past it, the agent did not do it */
const UPDATE_TAKES_S = 10 * 60;

/** none: up to date; byHand: too old to update by itself; asked: on its way; failed: asked, and nothing changed */
export type AgentUpdate = 'none' | 'byHand' | 'ready' | 'asked' | 'failed';

export function agentUpdate(machine: { status: string; lastSeenAt: number | null; agentVersion: string | null; updateAskedAt: number | null }, appVersion: string, nowMs = Date.now()): AgentUpdate {
    if (machine.status !== 'active' || !isAgentOutdated(machine, appVersion)) return 'none';
    if (machine.agentVersion === null) return 'byHand';
    if (machine.updateAskedAt === null) return 'ready';
    const askedFor = nowMs / 1000 - machine.updateAskedAt;
    if (askedFor < UPDATE_TAKES_S) return 'asked';
    // An older request was for an earlier version
    return askedFor < 24 * 60 * 60 ? 'failed' : 'ready';
}
