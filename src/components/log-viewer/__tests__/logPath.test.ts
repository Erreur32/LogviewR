import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createLatestRun } from '../../../utils/latestRun.js';
import { displayPath, findLog, isReceivedLog, lastingPath, logFileName, logKey } from '../../../utils/logPath.js';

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

    it('opens a kept log on its latest day, and a past day only when asked', () => {
        const day = (date: string) => ({ path: RECEIVED.replace('20261219', date) });
        const files = [day('20261218'), day('20261220'), day('20261219'), { path: '/var/log/syslog' }];
        const key = logKey(RECEIVED);
        assert.equal(displayPath(key), 'proxy-host-155_access.log');
        assert.equal(findLog(files, key)?.path, day('20261220').path);
        assert.equal(findLog(files, RECEIVED)?.path, RECEIVED);
        assert.equal(findLog(files, day('20261201').path), undefined);
        assert.equal(findLog(files, '/var/log/syslog')?.path, '/var/log/syslog');
        assert.deepEqual([lastingPath(files, day('20261220').path), lastingPath(files, RECEIVED), lastingPath(files, '/var/log/syslog')], [key, RECEIVED, '/var/log/syslog']);
    });

    it('shows the regex of another machine by the path of the log there', () => {
        assert.equal(displayPath('/@remote/4a32061670c4edb7/var/log/nginx/access.log'), '/var/log/nginx/access.log');
    });

    it('drops the answer of a request once another one was started', () => {
        const start = createLatestRun();
        const first = start();
        assert.equal(first(), true);
        const second = start();
        assert.deepEqual([first(), second()], [false, true]);
    });

    it('tells a received log from a rotated copy', () => {
        assert.equal(isReceivedLog(RECEIVED), true);
        assert.equal(isReceivedLog('/var/log/apache2/access.log.20261219'), false);
    });
});
