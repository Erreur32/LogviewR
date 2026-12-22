/**
 * Picks the version announced by the update banner among the GitHub releases.
 *
 * A tag or an image is not enough: they exist some minutes before the release is
 * signed and published, and only then does the `latest` image move.
 */

export interface GitHubRelease {
    tag_name: string;
    draft: boolean;
    prerelease: boolean;
    body?: string | null;
}

/** Compare two x.y.z versions: 1 if v1 > v2, -1 if v1 < v2, 0 if equal */
export function compareVersions(v1: string, v2: string): number {
    const parts1 = v1.split('.').map(Number);
    const parts2 = v2.split('.').map(Number);
    for (let i = 0; i < Math.max(parts1.length, parts2.length); i++) {
        const diff = (parts1[i] || 0) - (parts2[i] || 0);
        if (diff !== 0) return Math.sign(diff);
    }
    return 0;
}

/** Highest published stable release, or null when there is none */
export function pickLatestRelease(releases: GitHubRelease[]): { version: string; notes?: string } | null {
    const [latest] = releases
        .filter(r => !r.draft && !r.prerelease && /^v?\d+\.\d+\.\d+$/.test(r.tag_name))
        .map(r => ({ version: r.tag_name.replace(/^v/, ''), notes: r.body || undefined }))
        .sort((a, b) => compareVersions(b.version, a.version));
    return latest ?? null;
}

/** How long an answer is kept (ms): 10 minutes while the image of an update is not ready yet */
export function updateCacheMaxAge(result: { updateAvailable?: boolean; dockerReady?: boolean }, frequencyHours: number): number {
    return result.updateAvailable && !result.dockerReady ? 10 * 60_000 : frequencyHours * 3_600_000;
}
