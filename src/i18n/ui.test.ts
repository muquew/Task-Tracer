import { describe, expect, it } from 'vitest';
import { stringsFor } from './ui';

const CJK = /[㐀-鿿]/;

describe('ui strings', () => {
  it('english table contains no untranslated CJK strings', () => {
    const en = stringsFor('en');
    const offenders = Object.entries(en).filter(([, value]) =>
      CJK.test(typeof value === 'string' ? value : value.join(' ')),
    );
    expect(offenders).toEqual([]);
  });

  it('overdue row label is localized in both languages', () => {
    expect(stringsFor('en').overdueBy).toBe('Overdue');
    expect(stringsFor('zh-CN').overdueBy).toBe('已逾期');
  });

  it('zh and en expose identical keys', () => {
    expect(Object.keys(stringsFor('en')).sort()).toEqual(
      Object.keys(stringsFor('zh-CN')).sort(),
    );
  });
});
