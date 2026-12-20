/**
 * Way back in for an administrator who lost both the phone and the recovery codes:
 *   docker exec -u node logviewr node_modules/.bin/tsx server/cli/disableTwoFactor.ts <username>
 * The password stays the same; every session of the account ends.
 */

import { closeDatabase } from '../database/connection.js';
import { UserRepository } from '../database/models/User.js';
import { removeTwoFactor } from '../services/twoFactorService.js';

const username = process.argv[2];
const user = username ? UserRepository.findByUsername(username) : null;
if (!username) {
    process.stderr.write('Usage: disableTwoFactor.ts <username>\n');
    process.exitCode = 1;
} else if (!user) {
    process.stderr.write(`No account named "${username}"\n`);
    process.exitCode = 1;
} else {
    removeTwoFactor(user.id);
    process.stdout.write(`Two-factor sign-in is off for "${username}". Sign in with the password, then turn it on again in the profile.\n`);
}
closeDatabase();
