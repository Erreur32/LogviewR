/**
 * Update Check Routes
 * 
 * Checks for a newer published release on GitHub
 */

import express from 'express';
import expressRateLimit from 'express-rate-limit';
import { resolveClientIp } from '../utils/clientIp.js';
import { requireAuth, type AuthenticatedRequest, requireAdmin } from '../middleware/authMiddleware.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { getDatabase } from '../database/connection.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { logger } from '../utils/logger.js';
import { summarizeReleaseNotes } from '../utils/releaseNotes.js';
import { compareVersions, pickLatestRelease, type GitHubRelease } from '../utils/latestRelease.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const router = express.Router();

router.use(expressRateLimit({
    windowMs: 60_000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => resolveClientIp(req),
    validate: { trustProxy: false },
}));

// Get current version from package.json
function getCurrentVersion(): string {
  try {
    const packagePath = join(__dirname, '../../package.json');
    const packageJson = JSON.parse(readFileSync(packagePath, 'utf-8'));
    return packageJson.version || '0.0.0';
  } catch (error) {
    logger.error('Updates', `Error reading package.json: ${error instanceof Error ? error.message : String(error)}`);
    return '0.0.0';
  }
}

/** First 400 characters, cut between two words */
function shortenNotes(notes: string): string {
  const trimmed = notes.slice(0, 400);
  return trimmed.length < notes.length ? trimmed.replace(/\s+\S*$/, '') + '…' : trimmed;
}

/**
 * Extract release notes for a version from CHANGELOG.md.
 * Returns the user-facing summary (up to 400 chars), stripping technical sub-sections.
 */
function getReleaseNotesFromChangelog(version: string): string | undefined {
  try {
    const changelogPath = join(__dirname, '../../CHANGELOG.md');
    const content = readFileSync(changelogPath, 'utf-8');
    // Find the section header for this version: ## [x.y.z]
    const sectionHeader = `## [${version}]`;
    const start = content.indexOf(sectionHeader);
    if (start === -1) return undefined;
    const bodyStart = content.indexOf('\n', start) + 1;
    // Find the next version section
    const nextSection = content.indexOf('\n## [', bodyStart);
    const end = nextSection !== -1 ? nextSection : content.length;
    let section = content.slice(bodyStart, end).trim();
    // Remove technical sub-sections (#### headers and everything after until next ### or ##)
    section = section.replaceAll(/\n#### [\s\S]*?(?=\n### |\n## |\n#### |$)/g, '');
    // Remove markdown sub-headers (### ), keep their content
    section = section.replaceAll(/^### [^\n]+\n/gm, '');
    // Unwrap bold markers
    section = section.replaceAll(/\*\*([^*]+)\*\*/g, '$1');
    // Strip blockquote markers (> summary line)
    section = section.replaceAll(/^> /gm, '');
    // Collapse multiple blank lines
    section = section.replaceAll(/\n{3,}/g, '\n\n').trim();
    if (!section) return undefined;
    return shortenNotes(section);
  } catch { return undefined; }
}

/**
 * Check if a specific Docker image tag exists on GHCR (public anonymous check).
 * GHCR requires an anonymous Bearer token even for public images.
 * Returns true if the image manifest is present (build completed), false otherwise.
 */
async function checkDockerImageAvailable(version: string): Promise<boolean> {
  try {
    // Step 1: get anonymous pull token for the repository
    const tokenUrl = 'https://ghcr.io/token?scope=repository:erreur32/logviewr:pull&service=ghcr.io';
    const tokenRes = await fetch(tokenUrl, {
      headers: { 'User-Agent': 'LogviewR-UpdateChecker/1.0' },
    });
    if (!tokenRes.ok) {
      return false;
    }
    const tokenData = await tokenRes.json() as { token?: string };
    const token = tokenData.token;
    if (!token) return false;

    // Step 2: HEAD the manifest for the exact version tag
    const manifestUrl = `https://ghcr.io/v2/erreur32/logviewr/manifests/${version}`;
    const manifestRes = await fetch(manifestUrl, {
      method: 'HEAD',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Accept': [
          'application/vnd.oci.image.index.v1+json',
          'application/vnd.oci.image.manifest.v1+json',
          'application/vnd.docker.distribution.manifest.v2+json',
          'application/vnd.docker.distribution.manifest.list.v2+json',
        ].join(','),
        'User-Agent': 'LogviewR-UpdateChecker/1.0',
      },
    });

    const ok = manifestRes.status === 200;
    logger.debug('Updates', `GHCR image ${version}: ${ok ? 'available' : `not ready (${manifestRes.status})`}`);
    return ok;
  } catch (err) {
    logger.debug('Updates', `GHCR check error: ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}

/** GitHub said the anonymous quota is spent: no call before this time (ms), even with force. */
let rateLimitedUntil = 0;

/** Remember the GitHub reset time from a 403/429 answer (falls back to 15 min). */
function noteRateLimit(headers: Headers): void {
  const reset = Number.parseInt(headers.get('x-ratelimit-reset') ?? '', 10);
  rateLimitedUntil = Number.isFinite(reset) && reset * 1000 > Date.now() ? reset * 1000 : Date.now() + 15 * 60_000;
}

/**
 * GET /api/updates/check
 * Check for a newer published GitHub release
 */
router.get('/check', requireAuth, asyncHandler(async (req: AuthenticatedRequest, res) => {
  const db = getDatabase();
  const force = req.query.force === 'true';
  const readCache = (): { cachedAt: string; result: Record<string, unknown> } | null => {
    try {
      const row = db.prepare('SELECT value FROM app_config WHERE key = ?').get('update_check_cache') as { value: string } | undefined;
      return row ? JSON.parse(row.value) : null;
    } catch { return null; }
  };
  // Every answer goes through here, so a successful check is always cached (avoids GitHub rate limiting)
  const reply = (result: { latestVersion?: string | null; error?: string } & Record<string, unknown>) => {
    if (!result.error && result.latestVersion) {
      try {
        db.prepare(`
          INSERT INTO app_config (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
        `).run('update_check_cache', JSON.stringify({ cachedAt: new Date().toISOString(), result }));
      } catch { /* non-critical */ }
    }
    return res.json({ success: true, result });
  };

  // Check if update checking is enabled
  const updateConfigStmt = db.prepare('SELECT value FROM app_config WHERE key = ?');
  const updateConfigRow = updateConfigStmt.get('update_check_config') as { value: string } | undefined;

  let updateCheckEnabled = false;
  let frequencyHours = 24;
  if (updateConfigRow) {
    try {
      const config = JSON.parse(updateConfigRow.value);
      updateCheckEnabled = config.enabled === true;
      if (typeof config.frequency === 'number') frequencyHours = config.frequency;
    } catch {
      // ignore malformed config
    }
  }

  if (!updateCheckEnabled) {
    return reply({
        enabled: false,
        currentVersion: getCurrentVersion(),
        latestVersion: null,
        updateAvailable: false,
        message: 'Update checking is disabled'
      });
  }

  // Return cached result if fresh enough (avoids GitHub API rate limiting)
  const cached = readCache();
  if (!force && cached) {
    const ageMs = Date.now() - new Date(cached.cachedAt).getTime();
    if (ageMs < frequencyHours * 3_600_000) {
      logger.debug('Updates', `Returning cached result (age ${Math.round(ageMs / 60_000)}min, ttl ${frequencyHours}h)`);
      return res.json({ success: true, result: cached.result });
    }
  }
  // Quota spent: asking again only keeps it at zero for the whole LAN, wait for the reset
  if (Date.now() < rateLimitedUntil) {
    const error = `GitHub API rate limit exceeded. Next check after ${new Date(rateLimitedUntil).toLocaleTimeString('fr-FR')}.`;
    return res.json({ success: true, result: cached ? { ...cached.result, error } : { enabled: true, currentVersion: getCurrentVersion(), latestVersion: null, updateAvailable: false, error } });
  }

  const currentVersion = getCurrentVersion();
  const fail = (error: string) => reply({ enabled: true, currentVersion, latestVersion: null, updateAvailable: false, error });

  try {
    // Optional token from the environment, for a higher rate limit
    const githubToken = process.env.GITHUB_TOKEN;
    const headers: Record<string, string> = {
      'Accept': 'application/vnd.github+json',
      'User-Agent': 'LogviewR-UpdateChecker/1.0',
      'X-GitHub-Api-Version': '2022-11-28'
    };
    if (githubToken) {
      headers['Authorization'] = `token ${githubToken}`;
    }

    // Published releases only: falling back on tags or images would announce an unfinished version
    const response = await fetch('https://api.github.com/repos/erreur32/LogviewR/releases?per_page=30', { headers });

    if (response.status === 403 || response.status === 429) {
      noteRateLimit(response.headers);
      const remaining = response.headers.get('x-ratelimit-remaining') || '0';
      const resetTime = new Date(rateLimitedUntil).toLocaleString('fr-FR');
      const error = `GitHub API rate limit exceeded (remaining: ${remaining}). Reset at: ${resetTime}.`;
      logger.warn('Updates', error);
      return fail(error);
    }
    if (response.status === 404) {
      return fail('Repository not found or not accessible.');
    }
    if (!response.ok) {
      return fail(`GitHub Releases API error: ${response.status} ${response.statusText}`);
    }

    const latest = pickLatestRelease(await response.json() as GitHubRelease[]);
    if (!latest) {
      return fail('No published release found.');
    }
    logger.debug('Updates', `Latest published release: ${latest.version}`);

    const updateAvailable = compareVersions(latest.version, currentVersion) > 0;
    const dockerReady = updateAvailable ? await checkDockerImageAvailable(latest.version) : false;
    const fullNotes = latest.notes ?? getReleaseNotesFromChangelog(latest.version);

    return reply({
      enabled: true,
      currentVersion,
      latestVersion: latest.version,
      updateAvailable,
      dockerReady,
      releaseNotes: fullNotes && shortenNotes(fullNotes),
      releaseSummary: summarizeReleaseNotes(fullNotes),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    logger.error('Updates', `Error checking for updates: ${message}`);
    return fail(message);
  }
}));

/**
 * GET /api/updates/config
 * Get update check configuration
 */
router.get('/config', requireAuth, asyncHandler(async (req: AuthenticatedRequest, res) => {
  const db = getDatabase();
  const stmt = db.prepare('SELECT value FROM app_config WHERE key = ?');
  const row = stmt.get('update_check_config') as { value: string } | undefined;
  
  let config: { enabled: boolean; frequency: number } = { enabled: true, frequency: 24 };
  if (row) {
    try {
      const parsed = JSON.parse(row.value);
      config = {
        enabled: parsed.enabled === true,
        frequency: typeof parsed.frequency === 'number' ? parsed.frequency : 24,
      };
    } catch (error) {
      logger.error('Updates', `Error parsing update_check_config: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  res.json({
    success: true,
    result: config
  });
}));

/**
 * POST /api/updates/config
 * Update update check configuration
 */
router.post('/config', requireAuth, requireAdmin, asyncHandler(async (req: AuthenticatedRequest, res) => {
  const { enabled, frequency } = req.body;

  if (typeof enabled !== 'boolean') {
    return res.status(400).json({
      success: false,
      error: { message: 'enabled must be a boolean', code: 'INVALID_INPUT' }
    });
  }

  const VALID_FREQUENCIES = [1, 6, 12, 24, 168];
  const safeFrequency = VALID_FREQUENCIES.includes(frequency) ? frequency : 24;

  const db = getDatabase();
  const stmt = db.prepare(`
    INSERT INTO app_config (key, value, updated_at)
    VALUES (?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value,
      updated_at = CURRENT_TIMESTAMP
  `);

  const config = { enabled, frequency: safeFrequency };
  stmt.run('update_check_config', JSON.stringify(config));

  res.json({ success: true, result: config });
}));

export default router;
