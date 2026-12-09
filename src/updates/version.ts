// Semantic versions, as far as the update notice needs them. The host applies the same rule
// (src-tauri/src/updates.rs, `is_offered`); the window checks again before showing anything.

export interface Semver {
  major: number;
  minor: number;
  patch: number;
  /** Pre-release identifiers (`beta.1` → ['beta', '1']); empty for a stable release. */
  pre: string[];
}

const SEMVER = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

/** The parts of `text`, or null when it is not a semantic version. */
export function parseVersion(text: string): Semver | null {
  const m = SEMVER.exec(text.trim());
  if (!m) return null;
  const [major, minor, patch] = [m[1], m[2], m[3]].map(Number);
  if (![major, minor, patch].every(Number.isSafeInteger)) return null;
  return { major, minor, patch, pre: m[4] ? m[4].split('.') : [] };
}

function comparePre(a: string[], b: string[]): number {
  // A stable release comes after its pre-releases.
  if (a.length === 0 || b.length === 0) return a.length === b.length ? 0 : a.length === 0 ? 1 : -1;
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    if (a[i] === undefined) return -1;
    if (b[i] === undefined) return 1;
    const an = /^\d+$/.test(a[i]) ? Number(a[i]) : null;
    const bn = /^\d+$/.test(b[i]) ? Number(b[i]) : null;
    if (an !== null && bn !== null) {
      if (an !== bn) return an < bn ? -1 : 1;
    } else if (an !== null || bn !== null) {
      return an !== null ? -1 : 1; // numbers come before words
    } else if (a[i] !== b[i]) {
      return a[i] < b[i] ? -1 : 1;
    }
  }
  return 0;
}

/** Negative, zero or positive, as `a` comes before, with or after `b` (build metadata ignored). */
export function compareVersions(a: Semver, b: Semver): number {
  return a.major - b.major || a.minor - b.minor || a.patch - b.patch || comparePre(a.pre, b.pre);
}

/**
 * True when `candidate` may be offered to an app running `current`: both are versions, the
 * candidate is a stable release (pre-releases are ignored) and it is newer (never a downgrade).
 */
export function isOffered(current: string, candidate: string): boolean {
  const from = parseVersion(current);
  const to = parseVersion(candidate);
  if (!from || !to || to.pre.length > 0) return false;
  return compareVersions(to, from) > 0;
}
