import { describe, it, expect } from 'vitest';
import { cn } from '@/lib/utils';

describe('cn utility', () => {
  it('merges class names', () => {
    expect(cn('px-2', 'py-1')).toBe('px-2 py-1');
  });

  it('handles conditional classes', () => {
    const active = true;
    expect(cn('base', active && 'active')).toBe('base active');
    expect(cn('base', !active && 'active')).toBe('base');
  });

  it('merges tailwind conflicts', () => {
    // tw-merge should resolve px-2 vs px-4
    expect(cn('px-2', 'px-4')).toBe('px-4');
  });

  it('handles arrays', () => {
    expect(cn(['px-2', 'py-1'])).toBe('px-2 py-1');
  });

  it('filters falsy values', () => {
    expect(cn('base', undefined, null, false, 'end')).toBe('base end');
  });
});
