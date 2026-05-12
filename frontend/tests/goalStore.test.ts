import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useGoals } from '@/stores/goalStore';
import type { Goal } from '@/types/goal';

// Mock the api module
vi.mock('@/lib/api', () => ({
  api: vi.fn(),
  ApiError: class extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  },
}));

const mockGoal: Goal = {
  id: 'goal-1',
  name: 'Learn DSA',
  icon: '📚',
  description: 'Master data structures',
  topic: 'DSA',
  difficulty: 'Intermediate',
  goalType: 'ai_generated',
  status: 'active',
  priority: 'P1',
  isFocus: false,
  isPublic: false,
  progress: 0,
  estimatedHours: 40,
  startDate: '2024-01-01',
  deadline: '2024-02-01',
  xpReward: 100,
  badgeKey: null,
  streak: 0,
  modules: [
    {
      moduleId: 'mod-1',
      title: 'Arrays & Strings',
      description: 'Basic data structures',
      topics: ['arrays', 'strings'],
      difficulty: 'Easy',
      status: 'not_started',
      estimatedHours: 5,
      actualMinutes: 0,
      quizScore: null,
      problemSlugs: ['two-sum'],
      problemsSolved: 0,
      completedAt: null,
      dueDate: null,
    },
  ],
  resources: [],
  rationale: 'Test rationale',
  templateId: null,
  createdAt: '2024-01-01',
  updatedAt: '2024-01-01',
};

describe('goalStore', () => {
  beforeEach(() => {
    // Reset store state
    useGoals.setState({
      goals: [],
      loading: false,
      loaded: false,
      lastFetchAt: 0,
      recommended: [],
      recommendedLoaded: false,
      recommendedLoading: false,
    });
  });

  describe('upsert', () => {
    it('adds a new goal', () => {
      useGoals.getState().upsert(mockGoal);
      expect(useGoals.getState().goals).toHaveLength(1);
      expect(useGoals.getState().goals[0].id).toBe('goal-1');
    });

    it('updates an existing goal', () => {
      useGoals.getState().upsert(mockGoal);
      const updated = { ...mockGoal, name: 'Updated DSA' };
      useGoals.getState().upsert(updated);
      expect(useGoals.getState().goals).toHaveLength(1);
      expect(useGoals.getState().goals[0].name).toBe('Updated DSA');
    });
  });

  describe('remove', () => {
    it('removes a goal by id', () => {
      useGoals.getState().upsert(mockGoal);
      useGoals.getState().remove('goal-1');
      expect(useGoals.getState().goals).toHaveLength(0);
    });

    it('does nothing for unknown id', () => {
      useGoals.getState().upsert(mockGoal);
      useGoals.getState().remove('unknown');
      expect(useGoals.getState().goals).toHaveLength(1);
    });
  });

  describe('getById', () => {
    it('returns goal by id', () => {
      useGoals.getState().upsert(mockGoal);
      const found = useGoals.getState().getById('goal-1');
      expect(found?.name).toBe('Learn DSA');
    });

    it('returns undefined for missing id', () => {
      expect(useGoals.getState().getById('nope')).toBeUndefined();
    });
  });
});
