import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { agentState, agentUpdate, isAgentOutdated } from '../agentState.js';

const NOW = 1_800_000_000;
const agent = (over: object = {}) => ({ status: 'active' as const, lastSeenAt: NOW - 10, agentVersion: '0.25.4' as string | null, updateAskedAt: null as number | null, ...over });

describe('agents', () => {
    it('tells the ones that send logs from the silent ones', () => {
        const state = (over: object) => agentState(agent(over), NOW * 1000);
        assert.deepEqual([{}, { lastSeenAt: NOW - 3700 }, { lastSeenAt: null }, { status: 'revoked' }, { status: 'waiting' }].map(state), ['online', 'silent', 'neverSeen', 'revoked', 'waiting']);
    });

    it('compares versions as numbers; one that does not tell its version is old', () => {
        const outdated = (agentVersion: string | null, lastSeenAt: number | null = NOW) => isAgentOutdated({ agentVersion, lastSeenAt }, '0.25.10');
        assert.deepEqual([outdated('0.25.9'), outdated('0.25.10'), outdated('0.26.0'), outdated(null), outdated(null, null)], [true, false, false, true, false]);
    });

    it('says where the update of an agent is', () => {
        const update = (over: object) => agentUpdate(agent(over), '0.25.5', NOW * 1000);
        assert.deepEqual([{}, { agentVersion: '0.25.5' }, { agentVersion: null }, { status: 'revoked' }].map(update), ['ready', 'none', 'byHand', 'none']);
        assert.deepEqual([60, 900, 100_000].map((ago) => update({ updateAskedAt: NOW - ago })), ['asked', 'failed', 'ready']);
    });
});
