// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { MantineProvider } from '@mantine/core';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

function makePost(rkey: string, text: string, rootUri?: string) {
  return {
    uri: `at://did:plc:alice/app.bsky.feed.post/${rkey}`,
    cid: `cid-${rkey}`,
    author: { did: 'did:plc:alice', handle: 'alice.bsky.social' },
    record: {
      $type: 'app.bsky.feed.post',
      text,
      createdAt: '2026-01-01T00:00:00Z',
      ...(rootUri ? { reply: { root: { uri: rootUri, cid: 'c' }, parent: { uri: rootUri, cid: 'c' } } } : {}),
    },
    indexedAt: '2026-01-01T00:00:00Z',
  };
}

describe('ReplyList', () => {
  it('loads posts, filters non-self roots, paginates, searches, and selects a post', async () => {
    const get = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        data: {
          cursor: 'c2',
          posts: [
            makePost('p1', 'my own root post'),
            makePost('p2', 'other root reply', 'at://did:plc:bob/app.bsky.feed.post/root'),
          ],
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        data: {
          cursor: '',
          posts: [makePost('p3', 'next page post', 'at://did:plc:alice/app.bsky.feed.post/root')],
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        data: { cursor: '', posts: [makePost('p4', 'searched post')] },
      });

    useXrpcAgentStore.setState({ agent: { get } as never });
    const handleSetPost = vi.fn();

    render(
      <MantineProvider>
        <ReplyList did="did:plc:alice" handleSetPost={handleSetPost} />
      </MantineProvider>,
    );

    expect(await screen.findByText('my own root post')).toBeInTheDocument();
    expect(screen.queryByText('other root reply')).not.toBeInTheDocument();

    // Pagination button (next posts)
    const buttons = screen.getAllByRole('button');
    await act(async () => {
      fireEvent.click(buttons[buttons.length - 1]!);
    });
    expect(await screen.findByText('next page post')).toBeInTheDocument();

    // Search
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'query' } });
    fireEvent.click(screen.getAllByRole('button')[0]!);
    expect(await screen.findByText('searched post')).toBeInTheDocument();

    // Select post via Reply-to-this button
    const replyBtns = screen.getAllByRole('button');
    fireEvent.click(replyBtns[replyBtns.length - 1]!);
    expect(handleSetPost).toHaveBeenCalledWith(expect.objectContaining({ uri: 'at://did:plc:alice/app.bsky.feed.post/p4' }));
  });
});
