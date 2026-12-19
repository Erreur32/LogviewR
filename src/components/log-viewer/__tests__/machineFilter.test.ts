import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_MACHINES, isOnMachine, LOCAL_MACHINE_ID } from '../../../stores/machinesStore.js';

const MACHINE = '4a32061670c4edb7';
const RECEIVED = `/@remote/${MACHINE}/19094f655541550a/access.log.20261219`;

describe('logs of the machine chosen', () => {
    it('keeps each log with its own machine, and all of them together', () => {
        assert.deepEqual([MACHINE, LOCAL_MACHINE_ID, ALL_MACHINES, '0000000000000000'].map((id) => isOnMachine(RECEIVED, id)), [true, false, true, false]);
        assert.deepEqual([MACHINE, LOCAL_MACHINE_ID, ALL_MACHINES].map((id) => isOnMachine('/var/log/syslog', id)), [false, true, true]);
    });
});
