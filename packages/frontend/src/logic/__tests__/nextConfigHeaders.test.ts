import { describe, expect, it } from 'vitest';
import nextConfig from '../../../next.config.js';

type HeaderRule = {
  source: string;
  headers: { key: string; value: string }[];
};

describe('next.config headers', () => {
  it('sets no-referrer for atpassport paths after the global rule', async () => {
    const rules = (await nextConfig.headers!()) as HeaderRule[];
    const globalRuleIndex = rules.findIndex((rule) => rule.source === '/:path*');
    expect(globalRuleIndex).toBeGreaterThanOrEqual(0);
    expect(rules[globalRuleIndex].headers).toContainEqual({
      key: 'Referrer-Policy',
      value: 'strict-origin-when-cross-origin',
    });

    const atpassportRules = rules.filter(
      (rule) => rule.source === '/api/oauth/atpassport' || rule.source === '/api/oauth/atpassport/:path*',
    );
    expect(atpassportRules.map((rule) => rule.source)).toEqual([
      '/api/oauth/atpassport',
      '/api/oauth/atpassport/:path*',
    ]);
    for (const rule of atpassportRules) {
      expect(rules.indexOf(rule)).toBeGreaterThan(globalRuleIndex);
      expect(rule.headers).toContainEqual({
        key: 'Referrer-Policy',
        value: 'no-referrer',
      });
    }
  });
});
