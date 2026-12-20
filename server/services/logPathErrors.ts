/** Refusals of the log path guard. Their messages are safe to return. */

export class LogPathDeniedError extends Error {
    readonly status = 403;
    constructor(message = 'This file is outside the log directories configured for this plugin') {
        super(message);
        this.name = 'LogPathDeniedError';
    }
}

/** The logs folder of the plugin leads elsewhere than when an admin chose it */
export class LogFolderReplacedError extends LogPathDeniedError {
    constructor() {
        super('The logs folder of this plugin was replaced by a link since it was chosen. To accept it, save another folder in the plugin settings, then this one again');
    }
}
