import { describe, expect, it } from 'vitest';
import { parseProjectColors, useProjectColorStore } from './project-colors';
import { projectColor } from './selectors';

describe('parseProjectColors', () => {
  it('keeps only valid palette indexes keyed by name', () => {
    expect(
      parseProjectColors(
        JSON.stringify({ Lab: 3, Bad: 8, Neg: -1, Frac: 1.5, Str: '2', '': 1 }),
      ),
    ).toEqual({ Lab: 3 });
  });

  it('tolerates corrupt or non-object storage', () => {
    expect(parseProjectColors(null)).toEqual({});
    expect(parseProjectColors('not json')).toEqual({});
    expect(parseProjectColors('[1,2]')).toEqual({});
    expect(parseProjectColors('"x"')).toEqual({});
  });
});

describe('project color choice', () => {
  it('chosen index wins over the hash color; clearing restores it', () => {
    const store = useProjectColorStore.getState();
    store.setProjectColor('Lab', 5);
    expect(useProjectColorStore.getState().colors.Lab).toBe(5);
    expect(projectColor('Lab', 5)).toBe('var(--proj-5)');
    store.setProjectColor('Lab', null);
    expect(useProjectColorStore.getState().colors.Lab).toBeUndefined();
    expect(projectColor('Lab')).toMatch(/^var\(--proj-[0-7]\)$/);
  });

  it('rename carries the chosen color to the new name', () => {
    const store = useProjectColorStore.getState();
    store.setProjectColor('Old', 2);
    store.renameProjectColor('Old', 'New');
    const colors = useProjectColorStore.getState().colors;
    expect(colors.Old).toBeUndefined();
    expect(colors.New).toBe(2);
    store.setProjectColor('New', null);
  });
});
