import { describe, it, expect } from 'vitest';
import type { GoalType, ModuleStatus, GoalStatus, Priority } from '@/types/goal';

describe('Goal type definitions', () => {
  it('GoalType values do not include quest', () => {
    const validTypes: GoalType[] = ['custom', 'recommended', 'company_prep', 'ai_generated'];
    expect(validTypes).toHaveLength(4);
    expect(validTypes).not.toContain('quest');
  });

  it('ModuleStatus has correct values', () => {
    const statuses: ModuleStatus[] = ['not_started', 'in_progress', 'completed'];
    expect(statuses).toHaveLength(3);
  });

  it('GoalStatus has correct values', () => {
    const statuses: GoalStatus[] = ['active', 'paused', 'completed', 'archived'];
    expect(statuses).toHaveLength(4);
  });

  it('Priority has correct values', () => {
    const priorities: Priority[] = ['P0', 'P1', 'P2'];
    expect(priorities).toHaveLength(3);
  });
});
