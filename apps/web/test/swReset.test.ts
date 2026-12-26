import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isIosHubPathname, shouldAttemptIosEscape } from '../src/services/swReset';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe('swReset helpers', () => {
  it('detects /ios hub paths without matching unrelated routes', () => {
    assert.equal(isIosHubPathname('/ios'), true);
    assert.equal(isIosHubPathname('/ios/'), true);
    assert.equal(isIosHubPathname('/ios/index.html'), true);
    assert.equal(isIosHubPathname('/'), false);
    assert.equal(isIosHubPathname('/settings'), false);
    assert.equal(isIosHubPathname('/iosapp'), false);
    assert.equal(isIosHubPathname('/api/ios'), false);
  });

  it('throttles repeated escape attempts for 10 seconds to prevent redirect loops', () => {
    const storage = createMemoryStorage();
    assert.equal(shouldAttemptIosEscape(storage, 1_000), true);
    assert.equal(shouldAttemptIosEscape(storage, 5_000), false);
    assert.equal(shouldAttemptIosEscape(storage, 10_999), false);
    assert.equal(shouldAttemptIosEscape(storage, 11_000), true);
  });
});
