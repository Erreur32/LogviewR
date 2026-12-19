import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { displayPath, isReceivedLog, logFileName } from '../../../utils/logPath.js';

const RECEIVED = '/@remote/4a32061670c4edb7/19094f655541550a/proxy-host-155_access.log.20261219';

describe('path of a log on screen', () => {
    it('shows the name and the day of a received log, never its reference', () => {
        assert.equal(displayPath(RECEIVED), 'proxy-host-155_access.log (2026-12-19)');
        assert.equal(logFileName(RECEIVED), 'proxy-host-155_access.log (2026-12-19)');
    });

    it('leaves local paths as they are, without the Docker prefix', () => {
        assert.equal(displayPath('/host/var/log/apache2/access.log.1'), '/var/log/apache2/access.log.1');
        assert.equal(logFileName('/host/var/log/apache2/access.log.1'), 'access.log.1');
    });

    it('tells a received log from a rotated copy', () => {
        assert.equal(isReceivedLog(RECEIVED), true);
        assert.equal(isReceivedLog('/var/log/apache2/access.log.20261219'), false);
    });
});
