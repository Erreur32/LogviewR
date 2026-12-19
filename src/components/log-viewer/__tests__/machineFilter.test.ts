import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_MACHINES, hasService, isOnMachine, LOCAL_MACHINE_ID, viewToOpen } from '../../../stores/machinesStore.js';

const MACHINE = '4a32061670c4edb7';
const RECEIVED = `/@remote/${MACHINE}/19094f655541550a/access.log.20261219`;

describe('logs of the machine chosen', () => {
    it('keeps each log with its own machine, and all of them together', () => {
        assert.deepEqual([MACHINE, LOCAL_MACHINE_ID, ALL_MACHINES, '0000000000000000'].map((id) => isOnMachine(RECEIVED, id)), [true, false, true, false]);
        assert.deepEqual([MACHINE, LOCAL_MACHINE_ID, ALL_MACHINES].map((id) => isOnMachine('/var/log/syslog', id)), [false, true, true]);
    });
});

describe('services of the machine chosen', () => {
    const services = { [LOCAL_MACHINE_ID]: ['host-system'], [MACHINE]: ['host-system', 'apache'], '0000000000000000': [] };

    it('hides a service only when the machine is known not to have it', () => {
        assert.equal(hasService(services, LOCAL_MACHINE_ID, 'apache'), false);
        assert.equal(hasService(services, MACHINE, 'apache'), true);
        for (const id of [undefined, 'ffffffffffffffff', '0000000000000000', 'constructor']) assert.equal(hasService(services, id, 'apache'), true);
        assert.equal(hasService(null, LOCAL_MACHINE_ID, 'apache'), true);
    });

    it('keeps the machine just chosen, or else the service asked', () => {
        assert.deepEqual(viewToOpen(services, LOCAL_MACHINE_ID, 'apache', true), { machineId: LOCAL_MACHINE_ID, pluginId: 'host-system' });
        assert.deepEqual(viewToOpen(services, LOCAL_MACHINE_ID, 'apache', false), { machineId: MACHINE, pluginId: 'apache' });
        assert.deepEqual(viewToOpen(services, LOCAL_MACHINE_ID, 'nginx', false), { machineId: LOCAL_MACHINE_ID, pluginId: 'host-system' });
        assert.deepEqual(viewToOpen(services, MACHINE, 'apache', true), { machineId: MACHINE, pluginId: 'apache' });
        assert.deepEqual(viewToOpen(null, LOCAL_MACHINE_ID, 'apache', true), { machineId: LOCAL_MACHINE_ID, pluginId: 'apache' });
    });
});
