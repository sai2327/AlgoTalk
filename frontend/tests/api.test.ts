import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ApiError, setAccessToken, getAccessToken } from '@/lib/api';

describe('ApiError', () => {
  it('creates with status and message', () => {
    const err = new ApiError(404, 'Not found');
    expect(err.status).toBe(404);
    expect(err.message).toBe('Not found');
    expect(err).toBeInstanceOf(Error);
  });

  it('creates with details', () => {
    const details = { field: 'email' };
    const err = new ApiError(422, 'Validation failed', details);
    expect(err.details).toEqual({ field: 'email' });
  });
});

describe('setAccessToken / getAccessToken', () => {
  beforeEach(() => {
    setAccessToken(null);
  });

  it('stores and retrieves token', () => {
    setAccessToken('test-token-123');
    expect(getAccessToken()).toBe('test-token-123');
  });

  it('clears token with null', () => {
    setAccessToken('abc');
    setAccessToken(null);
    expect(getAccessToken()).toBeNull();
  });
});
