// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { MantineProvider } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import DropdownMenu from '../DropdownMenu';
import { type PostListItem } from '@/types/types';

vi.mock('next/link', () => ({
  default: ({ children, href, ...props }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

vi.mock('@mantine/notifications', () => ({
  notifications: { show: vi.fn(), update: vi.fn() },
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
  vi.restoreAllMocks();
});

function makePost(overrides: Partial<PostListItem> = {}): PostListItem {
  return {
    blur: {
      $type: 'uk.skyblur.post',
      text: 'hello [world]',
      uri: 'at://did:plc:alice/app.bsky.feed.post/r1',
      createdAt: '2026-01-01T00:00:00Z',
      visibility: 'public',
    },
    blurATUri: 'at://did:plc:alice/uk.skyblur.post/r1',
    blurURL: 'https://skyblur.uk/post/did:plc:alice/r1',
    postURL: 'https://bsky.app/profile/did:plc:alice/post/r1',
    modal: false,
    isDetailDisplay: false,
    isDecrypt: false,
    ...overrides,
  };
}

describe('DropdownMenu', () => {
  it('supports share, clipboard copy, edit callback fallback, and restricted deletion', async () => {
    const shareMock = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new DOMException('cancel', 'AbortError'));
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { configurable: true, value: shareMock });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });

    const post = makePost({
      blurATUri: 'invalid-uri',
      blur: {
        $type: 'uk.skyblur.post',
        text: 'secret [text]',
        uri: 'at://did:plc:alice/app.bsky.feed.post/r1',
        createdAt: '2026-01-01T00:00:00Z',
        visibility: 'followers',
      },
    });
    const handleEdit = vi.fn();
    const setDeleteList = vi.fn();
    const agentPost = vi.fn().mockResolvedValue({ ok: true, data: {} });

    render(
      <MantineProvider>
        <DropdownMenu
          post={post}
          handleEdit={handleEdit}
          agent={{ post: agentPost } as never}
          did="did:plc:alice"
          setDeleteList={setDeleteList}
        />
      </MantineProvider>,
    );

    await userEvent.click(screen.getByTestId('post-menu'));
    fireEvent.click(await screen.findByText(/編集|Edit/i));
    expect(handleEdit).toHaveBeenCalledWith(post);

    await userEvent.click(screen.getByTestId('post-menu'));
    fireEvent.click(await screen.findByText(/共有|Share/i));
    await waitFor(() => expect(shareMock).toHaveBeenCalledTimes(1));

    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    await userEvent.click(screen.getByTestId('post-menu'));
    fireEvent.click(await screen.findByText(/共有|Share/i));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(post.blurURL));

    await userEvent.click(screen.getByTestId('post-menu'));
    fireEvent.click(await screen.findByText(/URL|Copy/i));
    await waitFor(() => expect(notifications.show).toHaveBeenCalled());

    await userEvent.click(screen.getByTestId('post-menu'));
    fireEvent.click(await screen.findByText(/削除|Delete/i));

    const dialog = await screen.findByRole('dialog');
    const buttons = dialog.querySelectorAll('button');
    fireEvent.click(buttons[buttons.length - 1]!);

    await waitFor(() => {
      expect(agentPost).toHaveBeenCalledWith('uk.skyblur.post.deleteStored', expect.any(Object));
      expect(setDeleteList).toHaveBeenCalled();
    });
  });

  it('handles edit links for password posts and delete failure recovery', async () => {
    const post = makePost({
      isDecrypt: true,
      blur: {
        $type: 'uk.skyblur.post',
        text: 'pw [post]',
        uri: 'at://did:plc:alice/app.bsky.feed.post/r2',
        createdAt: '2026-01-01T00:00:00Z',
        visibility: 'password',
      },
      blurATUri: 'at://did:plc:alice/uk.skyblur.post/r2',
    });
    const agentPost = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, data: { error: 'bsky error' } })
      .mockResolvedValueOnce({ ok: false, data: { error: 'skyblur error' } });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    render(
      <MantineProvider>
        <DropdownMenu
          post={post}
          handleEdit={null}
          agent={{ post: agentPost } as never}
          did="did:plc:alice"
          setDeleteList={vi.fn()}
        />
      </MantineProvider>,
    );

    await userEvent.click(screen.getByTestId('post-menu'));
    const editEl = (await screen.findByText(/編集|Edit/i)).closest('a');
    expect(editEl).toHaveAttribute('href', '/console/posts/did%3Aplc%3Aalice/r2/edit');

    fireEvent.click(await screen.findByText(/削除|Delete/i));
    const dialog = await screen.findByRole('dialog');
    const buttons = dialog.querySelectorAll('button');
    fireEvent.click(buttons[buttons.length - 1]!);

    await waitFor(() => {
      expect(notifications.update).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'Delete-process', title: 'Error' }),
      );
    });
  });
});
