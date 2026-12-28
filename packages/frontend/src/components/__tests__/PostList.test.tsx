// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { MantineProvider } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PostList } from '../PostList';
import { useXrpcAgentStore } from '@/state/XrpcAgent';

vi.mock('@/components/DropdownMenu', () => ({ default: () => <div data-testid="dropdown-menu" /> }));
vi.mock('@/components/PostTextWithBold', () => ({
  default: ({ postText }: { postText: string }) => <div data-testid="post-text">{postText}</div>,
}));
vi.mock('@/components/Reaction', () => ({ default: () => <div data-testid="reaction" /> }));
vi.mock('@/components/Loading', () => ({ default: () => <div data-testid="loading" /> }));
vi.mock('@mantine/notifications', () => ({
  notifications: { show: vi.fn(), hide: vi.fn(), clean: vi.fn() },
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
  useXrpcAgentStore.setState({ did: '', isSessionChecked: false, apiProxyAgent: {} as never });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('PostList', () => {
  it('loads initial posts and triggers paginated fetch on intersection', async () => {
    let observerCallback: ((entries: Array<{ isIntersecting: boolean }>) => void) | null = null;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(cb: (entries: Array<{ isIntersecting: boolean }>) => void) {
          observerCallback = cb;
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );

    const get = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        data: {
          cursor: 'cursor-2',
          records: [
            {
              uri: 'at://did:plc:postlist/uk.skyblur.post/1',
              cid: 'cid-1',
              value: {
                text: 'hello',
                additional: 'details',
                uri: 'at://did:plc:postlist/app.bsky.feed.post/1',
                createdAt: '2026-01-01T00:00:00Z',
                visibility: 'public',
              },
            },
          ],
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

    fireEvent.click(screen.getByTestId('post-text'));
    expect(await screen.findByText('details')).toBeInTheDocument();

    await act(async () => {
      observerCallback?.([{ isIntersecting: true }]);
    });

    await waitFor(() => {
      expect(get).toHaveBeenCalledTimes(2);
    });
  });

  it('handles restricted reveal, password unlock, all visibility icons, and empty/error states', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ error: 'bad pass' }, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ text: 'decrypted post', additional: 'decrypted add' }, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const apiProxyPost = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, data: { text: '○○', additional: '', errorCode: 'NotFollower' } })
      .mockResolvedValueOnce({ ok: true, data: { text: 'revealed follower text', additional: '' } });

    const get = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        cursor: '',
        records: [
          {
            uri: 'at://did:plc:postlist/uk.skyblur.post/pw',
            cid: 'cid-pw',
            value: {
              text: '○○○',
              uri: 'at://did:plc:postlist/app.bsky.feed.post/pw',
              createdAt: '2026-01-05T00:00:00Z',
              visibility: 'password',
              encryptBody: { ref: { $link: 'bafyenc1' } },
            },
          },
          {
            uri: 'at://did:plc:postlist/uk.skyblur.post/f',
            cid: 'cid-f',
            value: {
              text: '○○',
              uri: 'at://did:plc:postlist/app.bsky.feed.post/f',
              createdAt: '2026-01-04T00:00:00Z',
              visibility: 'followers',
            },
          },
          {
            uri: 'at://did:plc:postlist/uk.skyblur.post/fl',
            cid: 'cid-fl',
            value: { text: 'f', uri: 'at://did:plc:postlist/app.bsky.feed.post/fl', createdAt: '2026-01-03T00:00:00Z', visibility: 'following' },
          },
          {
            uri: 'at://did:plc:postlist/uk.skyblur.post/m',
            cid: 'cid-m',
            value: { text: 'm', uri: 'at://did:plc:postlist/app.bsky.feed.post/m', createdAt: '2026-01-02T00:00:00Z', visibility: 'mutual' },
          },
          {
            uri: 'at://did:plc:postlist/uk.skyblur.post/l',
            cid: 'cid-l',
            value: { text: 'l', uri: 'at://did:plc:postlist/app.bsky.feed.post/l', createdAt: '2026-01-01T00:00:00Z', visibility: 'list' },
          },
          {
            uri: 'at://did:plc:postlist/uk.skyblur.post/lg',
            cid: 'cid-lg',
            value: { text: 'lg', uri: 'at://did:plc:postlist/app.bsky.feed.post/lg', createdAt: '2025-12-31T00:00:00Z', visibility: 'login' },
          },
        ],
      },
    });

    useXrpcAgentStore.setState({
      did: 'did:plc:viewer',
      isSessionChecked: true,
      apiProxyAgent: { post: apiProxyPost } as never,
    });

    const { container } = render(
      <MantineProvider>
        <PostList did="did:plc:postlist" agent={{ get } as never} handleEdit={vi.fn()} />
      </MantineProvider>,
    );

    await screen.findByText('○○○');
    const decryptBtn = screen.getByRole('button', { name: /解除|Unlock/i });

    // Empty password -> notification
    fireEvent.click(decryptBtn);
    expect(notifications.show).toHaveBeenCalled();

    // 403 -> error notification, then 200 -> decrypted
    const pwInput = container.querySelector('input[type="password"]') as HTMLInputElement;
    fireEvent.change(pwInput, { target: { value: 'wrong' } });
    await act(async () => {
      fireEvent.click(decryptBtn);
    });
    fireEvent.change(pwInput, { target: { value: 'correct' } });
    await act(async () => {
      fireEvent.click(decryptBtn);
    });
    expect(await screen.findByText('decrypted post')).toBeInTheDocument();

    // Restricted tap-to-reveal error then success
    fireEvent.click(screen.getByText('○○'));
    await waitFor(() => expect(apiProxyPost).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByText('○○'));
    expect(await screen.findByText('revealed follower text')).toBeInTheDocument();
  });
});
