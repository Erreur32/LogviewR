import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_MACHINES, currentServerPath, hasService, isOnMachine, LOCAL_MACHINE_ID, machinesWith, placesWith, viewToOpen } from '../../../stores/machinesStore.js';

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

    it('lists the machines that have a service', () => {
        const machines = [LOCAL_MACHINE_ID, MACHINE, '0000000000000000', 'ffffffffffffffff'].map((id) => ({ id, name: id }));
        const idsWith = (pluginId: string): string[] => machinesWith(services, machines, pluginId).map(({ id }) => id);
        assert.deepEqual(idsWith('host-system'), [LOCAL_MACHINE_ID, MACHINE]);
        assert.deepEqual(idsWith('apache'), [MACHINE]);
        assert.deepEqual(idsWith('nginx'), []);
        assert.deepEqual(machinesWith(null, machines, 'apache'), []);
    });

    it('offers each server of the local machine, then the other machines', () => {
        const machines = [{ id: LOCAL_MACHINE_ID, name: 'here' }, { id: MACHINE, name: 'there' }];
        const servers = { apache: [{ name: '', path: '/a' }, { name: 'Shop', path: '/b' }] };
        const places = placesWith(services, servers, machines, 'apache');
        assert.deepEqual(places.map(({ name, machineId, serverPath }) => [name, machineId, serverPath]), [['here', LOCAL_MACHINE_ID, '/a'], ['Shop', LOCAL_MACHINE_ID, '/b'], ['there', MACHINE, undefined]]);
        assert.equal(new Set(places.map(({ id }) => id)).size, 3);
        assert.deepEqual(placesWith(services, {}, machines, 'apache').map(({ id }) => id), [MACHINE]);
    });

    it('shows the server chosen, or the first one when it is gone', () => {
        const servers = { apache: [{ name: '', path: '/a' }, { name: 'Shop', path: '/b' }] };
        assert.deepEqual(['/b', '/gone', undefined].map((chosen) => currentServerPath(servers, 'apache', chosen)), ['/b', '/a', '/a']);
        assert.equal(currentServerPath(servers, 'constructor', '/b'), undefined);
    });

    it('keeps the machine just chosen, or else the service asked', () => {
        assert.deepEqual(viewToOpen(services, LOCAL_MACHINE_ID, 'apache', true), { machineId: LOCAL_MACHINE_ID, pluginId: 'host-system' });
        assert.deepEqual(viewToOpen(services, LOCAL_MACHINE_ID, 'apache', false), { machineId: MACHINE, pluginId: 'apache' });
        assert.deepEqual(viewToOpen(services, LOCAL_MACHINE_ID, 'nginx', false), { machineId: LOCAL_MACHINE_ID, pluginId: 'host-system' });
        assert.deepEqual(viewToOpen(services, MACHINE, 'apache', true), { machineId: MACHINE, pluginId: 'apache' });
        assert.deepEqual(viewToOpen(null, LOCAL_MACHINE_ID, 'apache', true), { machineId: LOCAL_MACHINE_ID, pluginId: 'apache' });
    });
});
