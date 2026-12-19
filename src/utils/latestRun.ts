/**
 * Tells the answer of the last request from a late one: start() is called before each request, and
 * what it returns says afterwards whether another one was started since.
 */
export function createLatestRun(): () => () => boolean {
    let last = 0;
    return () => {
        last += 1;
        const run = last;
        return () => run === last;
    };
}
