/** Most bytes read at once: a block stays under the limits of the receiver, even when it does not compress */
export const CHUNK_BYTES = 900 * 1024;

export interface Block {
    /** Whole lines, ready to be sent */
    lines: Buffer;
    /** Where to go on once they are received, kept as JSON */
    cursor: unknown;
}

export interface Source {
    pluginId: string;
    logType: string;
    originPath: string;
    /** What follows the cursor (null: never read), or null when there is nothing new */
    read(cursor: unknown): Promise<Block | null>;
}

/** Line written where lines are missing, so that a loss is never silent */
export const marker = (text: string): Buffer => Buffer.from(`[logviewr-agent] ${text}\n`);
