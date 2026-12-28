// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { MantineProvider } from '@mantine/core';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PostList } from '../PostList';
import { useXrpcAgentStore } from '@/state/XrpcAgent';

vi.mock('@/components/DropdownMenu', () => ({ default: () => null }));
vi.mock('@/components/PostTextWithBold', () => ({ default: () => null }));
vi.mock('@/components/Reaction', () => ({ default: () => null }));
vi.mock('@/components/Loading', () => ({ default: () => null }));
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
  useXrpcAgentStore.setState({ did: '', isSessionChecked: false });
  vi.restoreAllMocks();
});

describe('PostList', () => {
  it('loads initial posts and triggers paginated fetch on intersection', async () => {
    let observerCallback: ((entries: Array<{ isIntersecting: boolean }>) => void) | null = null;
    vi.stubGlobal('IntersectionObserver', class {
      constructor(cb: (entries: Array<{ isIntersecting: boolean }>) => void) {
        observerCallback = cb;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    });

    const get = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        data: {
          cursor: 'cursor-2',
          records: [{
            uri: 'at://did:plc:postlist/uk.skyblur.post/1',
            cid: 'cid-1',
            value: {
              text: 'hello',
              uri: 'at://did:plc:postlist/app.bsky.feed.post/1',
              createdAt: '2026-01-01T00:00:00Z',
              visibility: 'public',
            },
          }],
        },
      })
      .mockResolvedValueOnce({ ok: true, data: { cursor: '', records: [] } });

    useXrpcAgentStore.setState({ did: 'did:plc:postlist', isSessionChecked: true });

    render(
      <MantineProvider>
        <PostList did="did:plc:postlist" agent={{ get } as never} handleEdit={null} />
      </MantineProvider>,
    );

    await waitFor(() => {
      expect(get).toHaveBeenCalledTimes(1);
      expect(observerCallback).not.toBeNull();
    });

    await act(async () => {
      observerCallback?.([{ isIntersecting: true }]);
    });

    await waitFor(() => {
      expect(get).toHaveBeenCalledTimes(2);
    });
  });
});
