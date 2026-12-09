import { describe, expect, it } from 'vitest';
import { compareVersions, isOffered, parseVersion } from './version';

describe('versions', () => {
  it('reads semantic versions, with or without a leading v', () => {
    expect(parseVersion('1.2.3')).toEqual({ major: 1, minor: 2, patch: 3, pre: [] });
    expect(parseVersion('v0.10.0-beta.2+build.5')).toEqual({ major: 0, minor: 10, patch: 0, pre: ['beta', '2'] });
    for (const bad of ['', '1.2', '01.2.3', '1.2.3.4', 'latest', '1.2.3-', '<b>1.2.3</b>']) {
      expect(parseVersion(bad), bad).toBeNull();
    }
  });

  it('orders them as semver does, not as text', () => {
    const order = ['0.9.9', '0.10.0-alpha', '0.10.0-alpha.1', '0.10.0-alpha.beta', '0.10.0-beta.2', '0.10.0-beta.11', '0.10.0', '1.0.0'];
    for (let i = 1; i < order.length; i += 1) {
      expect(compareVersions(parseVersion(order[i - 1])!, parseVersion(order[i])!), `${order[i - 1]} < ${order[i]}`).toBeLessThan(0);
    }
    expect(compareVersions(parseVersion('1.0.0+a')!, parseVersion('1.0.0+b')!)).toBe(0);
  });

  it('offers only a newer stable release: no pre-release, no downgrade, nothing unreadable', () => {
    expect(isOffered('0.1.0', '0.1.1')).toBe(true);
    expect(isOffered('0.9.0', '0.10.0')).toBe(true);
    expect(isOffered('0.2.0-beta.1', '0.2.0')).toBe(true);
    expect(isOffered('0.1.1', '0.1.1')).toBe(false);
    expect(isOffered('0.2.0', '0.1.9')).toBe(false);
    expect(isOffered('0.1.0', '0.2.0-rc.1')).toBe(false);
    expect(isOffered('0.1.0', 'garbage')).toBe(false);
    expect(isOffered('garbage', '9.9.9')).toBe(false);
  });
});
