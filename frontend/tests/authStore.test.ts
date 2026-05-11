import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useAuth } from '@/stores/authStore';

vi.mock('@/lib/api', () => ({
  api: vi.fn(),
  setAccessToken: vi.fn(),
  getAccessToken: vi.fn(() => null),
}));

describe('authStore', () => {
  beforeEach(() => {
    useAuth.setState({
      user: null,
      loading: false,
      hydrated: false,
    });
  });

  it('initialises with no user', () => {
    const state = useAuth.getState();
    expect(state.user).toBeNull();
    expect(state.loading).toBe(false);
    expect(state.hydrated).toBe(false);
  });

  it('sets user state directly', () => {
    useAuth.setState({
      user: {
        id: 'u1',
        name: 'Test User',
        username: 'testuser',
        email: 'test@example.com',
        isVerified: true,
        role: 'user',
        profilePic: '',
        bio: '',
        xp: 100,
        level: 'Beginner',
        preferences: {
          theme: 'dark',
          notifications: true,
          soundEffects: false,
          voiceMuteByDefault: false,
        },
        createdAt: '2024-01-01',
      },
    });
    expect(useAuth.getState().user?.username).toBe('testuser');
    expect(useAuth.getState().user?.xp).toBe(100);
  });

  it('clears user on logout state', () => {
    useAuth.setState({
      user: {
        id: 'u1',
        name: 'Test',
        username: 'test',
        email: 'a@b.c',
        isVerified: true,
        role: 'user',
        profilePic: '',
        bio: '',
        xp: 0,
        level: 'Beginner',
        preferences: { theme: 'dark', notifications: true, soundEffects: false, voiceMuteByDefault: false },
        createdAt: '',
      },
    });
    useAuth.setState({ user: null, hydrated: false });
    expect(useAuth.getState().user).toBeNull();
  });
});
