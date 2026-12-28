// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { MantineProvider } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PostDraftsButton } from '../PostDraftsButton';
import type { PostDraft } from '@/state/PostDrafts';

const pushMock = vi.fn();
const mockListPostDrafts = vi.fn();
const mockDeletePostDraft = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
}));

vi.mock('@mantine/notifications', () => ({
  notifications: { show: vi.fn() },
}));

vi.mock('@/state/PostDrafts', () => ({
  listPostDrafts: (...args: unknown[]) => mockListPostDrafts(...args),
  deletePostDraft: (...args: unknown[]) => mockDeletePostDraft(...args),
  draftPreview: (data: { text?: string } | null) => data?.text ?? '',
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
  pushMock.mockReset();
  mockListPostDrafts.mockReset();
  mockDeletePostDraft.mockReset();
  vi.restoreAllMocks();
});

const sampleDrafts: PostDraft[] = [
  {
    id: 'd1',
    ownerDid: 'did:plc:alice',
    updatedAt: Date.UTC(2026, 0, 1, 10, 0),
    data: { mode: 'create', authorDid: 'did:plc:alice', text: 'first draft', visibility: 'public' },
  },
  {
    id: 'd2',
    ownerDid: 'did:plc:alice',
    updatedAt: Date.UTC(2026, 0, 1, 11, 0),
    data: { mode: 'create', authorDid: 'did:plc:alice', text: 'second draft', visibility: 'password' },
  },
];

describe('PostDraftsButton', () => {
  it('lists drafts, navigates on click, and deletes selected drafts via bulk mode', async () => {
    mockListPostDrafts
      .mockResolvedValueOnce(sampleDrafts)
      .mockResolvedValueOnce(sampleDrafts)
      .mockResolvedValueOnce([]);
    mockDeletePostDraft.mockResolvedValue(undefined);

    render(
      <MantineProvider>
        <PostDraftsButton did="did:plc:alice" />
      </MantineProvider>,
    );

    const trigger = await screen.findByRole('button', { name: /\(2\)/ });
    fireEvent.click(trigger);

    expect(await screen.findByText('first draft')).toBeInTheDocument();
    fireEvent.click(screen.getByText('first draft'));
    expect(pushMock).toHaveBeenCalledWith('/console/posts/new?draft=d1');

    const listDialog = await screen.findByRole('dialog');
    const toggleBtn = within(listDialog).getByRole('button', { name: /一括削除|Delete/i });
    fireEvent.click(toggleBtn);

    const checkboxes = await screen.findAllByRole('checkbox');
    fireEvent.click(checkboxes[0]!);
    fireEvent.click(checkboxes[1]!);

    const deleteAction = within(listDialog).getByRole('button', { name: /^(削除|Delete)$/i });
    fireEvent.click(deleteAction);

    await screen.findByText('下書きを削除しますか？');
    const dialogs = await screen.findAllByRole('dialog');
    const confirmModal = dialogs[dialogs.length - 1]!;
    fireEvent.click(within(confirmModal).getByRole('button', { name: /^(削除|Delete)$/i }));

    await waitFor(() => {
      expect(mockDeletePostDraft).toHaveBeenCalledWith('did:plc:alice', 'd1');
      expect(mockDeletePostDraft).toHaveBeenCalledWith('did:plc:alice', 'd2');
    });
  });

  it('shows notification on draft load failure and supports single draft deletion confirm', async () => {
    mockListPostDrafts
      .mockRejectedValueOnce(new Error('load fail'))
      .mockResolvedValueOnce([sampleDrafts[0]!])
      .mockResolvedValueOnce([]);
    mockDeletePostDraft.mockRejectedValueOnce(new Error('delete fail'));

    render(
      <MantineProvider>
        <PostDraftsButton did="did:plc:alice" />
      </MantineProvider>,
    );

    await waitFor(() => {
      expect(notifications.show).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByRole('button'));
    const removeBtn = await screen.findByRole('button', { name: /^(削除|Delete) first draft$/i });
    fireEvent.click(removeBtn);

    await screen.findByText('下書きを削除しますか？');
    const dialogs = await screen.findAllByRole('dialog');
    const confirmModal = dialogs[dialogs.length - 1]!;
    fireEvent.click(within(confirmModal).getByRole('button', { name: /^(削除|Delete)$/i }));

    await waitFor(() => {
      expect(mockDeletePostDraft).toHaveBeenCalledWith('did:plc:alice', 'd1');
      expect(notifications.show).toHaveBeenCalledTimes(2);
    });
  });
});
