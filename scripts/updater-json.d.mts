// Types of scripts/updater-json.mjs, for its tests (src/__tests__/updater-json.test.ts).

export const REQUIRED_PLATFORMS: string[];

export interface UpdaterAsset {
  id: number;
  name: string;
}

export interface UpdaterJson {
  version: string;
  notes: string;
  pub_date: string;
  platforms: Record<string, { signature: string; url: string }>;
}

export function classifyAsset(name: string): { os: string; arch: string; kind: string } | null;

export function signedVersion(signature: string): string | null;

export function buildUpdaterJson(input: {
  version: string;
  notes: string;
  pubDate: string;
  repo: string;
  assets: UpdaterAsset[];
  signatures: Record<string, string>;
}): UpdaterJson;
