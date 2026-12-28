// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { MantineProvider } from '@mantine/core';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ReplyList } from '../ReplyList';
import { useXrpcAgentStore } from '@/state/XrpcAgent';

vi.mock('@mantine/notifications', () => ({
  notifications: { show: vi.fn(), hide: vi.fn() },
}));

beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: () => ({
      matches: false,
      media: '',
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  });
});

afterEach(() => {
  cleanup();
  useXrpcAgentStore.setState({ agent: undefined });
  vi.restoreAllMocks();
});

describe('ReplyList', () => {
  it('loads reply posts on mount when an agent is present', async () => {
    const get = vi.fn().mockResolvedValue({ ok: true, data: { posts: [], cursor: '' } });
    useXrpcAgentStore.setState({ agent: { get } as never });

    render(
      <MantineProvider>
        <ReplyList did="did:plc:reply-test" handleSetPost={vi.fn()} />
      </MantineProvider>,
    );

    await waitFor(() => {
      expect(get).toHaveBeenCalledOnce();
    });
  });
});
