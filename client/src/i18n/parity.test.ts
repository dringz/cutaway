import { describe, expect, it } from 'vitest';
import { I18N_NAMESPACES, resources, resolveLanguage } from './index';

function collectLeafEntries(
  obj: unknown,
  prefix = '',
): Array<{ key: string; value: unknown }> {
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) {
    return [{ key: prefix, value: obj }];
  }

  const entries: Array<{ key: string; value: unknown }> = [];
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const nextKey = prefix ? `${prefix}.${k}` : k;
    entries.push(...collectLeafEntries(v, nextKey));
  }
  return entries;
}

describe('i18n locale parity', () => {
  it('defines identical namespaces for en and zh-CN', () => {
    const enNamespaces = Object.keys(resources.en).sort();
    const zhNamespaces = Object.keys(resources['zh-CN']).sort();
    expect(enNamespaces).toEqual([...I18N_NAMESPACES].sort());
    expect(zhNamespaces).toEqual(enNamespaces);
  });

  for (const ns of I18N_NAMESPACES) {
    it(`has identical nested keys and non-empty strings in "${ns}"`, () => {
      const enEntries = collectLeafEntries(resources.en[ns]);
      const zhEntries = collectLeafEntries(resources['zh-CN'][ns]);

      const enKeys = enEntries.map((e) => e.key).sort();
      const zhKeys = zhEntries.map((e) => e.key).sort();

      expect(zhKeys).toEqual(enKeys);
      expect(enEntries.length).toBeGreaterThan(0);

      for (const entry of enEntries) {
        expect(typeof entry.value, `en:${ns}.${entry.key}`).toBe('string');
        expect((entry.value as string).trim().length, `en:${ns}.${entry.key}`).toBeGreaterThan(0);
      }

      for (const entry of zhEntries) {
        expect(typeof entry.value, `zh-CN:${ns}.${entry.key}`).toBe('string');
        expect((entry.value as string).trim().length, `zh-CN:${ns}.${entry.key}`).toBeGreaterThan(0);
      }
    });
  }

  it('resolves explicit language preferences directly', () => {
    expect(resolveLanguage('en')).toBe('en');
    expect(resolveLanguage('zh-CN')).toBe('zh-CN');
  });
});
