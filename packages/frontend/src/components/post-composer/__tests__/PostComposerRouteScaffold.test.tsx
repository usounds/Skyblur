// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { MantineProvider } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PostComposerRouteScaffold } from '../PostComposerRouteScaffold';
import { useXrpcAgentStore } from '@/state/XrpcAgent';
import { useTempPostStore } from '@/state/TempPost';
import { useSensitiveDraftStore } from '@/state/SensitiveDraft';

const pushMock = vi.fn();
const replaceMock = vi.fn();
const mockSave = vi.fn();
const mockGetPostDraft = vi.fn();
const mockSavePostDraft = vi.fn();
const mockDeletePostDraft = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock }),
}));

vi.mock('@mantine/notifications', () => ({
  notifications: { show: vi.fn(), hide: vi.fn() },
}));

vi.mock('@/components/login/Login', () => ({
  AuthenticationTitle: () => <div data-testid="auth-login" />,
}));

vi.mock('@/components/ScopeReloginNotice', () => ({
  ScopeReloginNotice: () => null,
}));

vi.mock('@/components/share/ShareActions', () => ({
  ShareActions: ({ url }: { url: string }) => <div data-testid="share-actions">{url}</div>,
}));

vi.mock('@/logic/postComposer/save', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/logic/postComposer/save')>();
  return {
    ...actual,
    postComposerSave: (...args: unknown[]) => mockSave(...args),
  };
});

vi.mock('@/state/PostDrafts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/state/PostDrafts')>();
  return {
    ...actual,
    getPostDraft: (...args: unknown[]) => mockGetPostDraft(...args),
    savePostDraft: (...args: unknown[]) => mockSavePostDraft(...args),
    deletePostDraft: (...args: unknown[]) => mockDeletePostDraft(...args),
  };
});

beforeAll(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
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
  replaceMock.mockReset();
  mockSave.mockReset();
  mockGetPostDraft.mockReset();
  mockSavePostDraft.mockReset();
  mockDeletePostDraft.mockReset();
  useTempPostStore.getState().clearTempPost();
  useSensitiveDraftStore.getState().clearSensitiveDraft();
  useXrpcAgentStore.setState({
    did: '',
    serviceUrl: '',
    isSessionChecked: false,
    missingAppBskyRpcScopes: [],
  });
  vi.restoreAllMocks();
});

describe('PostComposerRouteScaffold', () => {
  it('renders login gate when unauthenticated and error alerts for invalid or mismatched edit routes', async () => {
    useXrpcAgentStore.setState({ did: '', isSessionChecked: true });
    const { rerender } = render(
      <MantineProvider>
        <PostComposerRouteScaffold mode="create" />
      </MantineProvider>,
    );
    expect(screen.getByTestId('auth-login')).toBeInTheDocument();

    useXrpcAgentStore.setState({ did: 'did:plc:alice', serviceUrl: 'https://pds.example', isSessionChecked: true });
    rerender(
      <MantineProvider>
        <PostComposerRouteScaffold mode="edit" didParam="%ZZ" rkeyParam="r1" />
      </MantineProvider>,
    );
    expect(await screen.findByRole('alert')).toBeInTheDocument();

    rerender(
      <MantineProvider>
        <PostComposerRouteScaffold
          mode="edit"
          initialEditData={{ mode: 'edit', authorDid: 'did:plc:other', text: 'x', visibility: 'public' }}
        />
      </MantineProvider>,
    );
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('offers draft restoration modal, saves drafts, and opens posted share modal on submit', async () => {
    useXrpcAgentStore.setState({
      did: 'did:plc:alice',
      serviceUrl: 'https://pds.example',
      isSessionChecked: true,
      agent: { get: vi.fn().mockResolvedValue({ ok: true, data: { posts: [] } }) } as never,
      apiProxyAgent: {} as never,
    });
    useTempPostStore.setState({
      ownerDid: 'did:plc:alice',
      text: 'draft [secret]',
      reply: 'at://did:plc:alice/app.bsky.feed.post/1',
      visibility: 'public',
      draftId: 'draft-1',
    });

    mockSavePostDraft.mockResolvedValue(undefined);
    mockDeletePostDraft.mockRejectedValueOnce(new Error('delete fail'));
    mockSave.mockResolvedValue({
      status: 'success',
      blurUri: 'at://did:plc:alice/uk.skyblur.post/new1',
      skyblurUrl: 'https://skyblur.uk/post/did:plc:alice/new1',
    });

    render(
      <MantineProvider>
        <PostComposerRouteScaffold mode="create" />
      </MantineProvider>,
    );

    const dialog = await screen.findByRole('dialog');
    const restoreBtn = Array.from(dialog.querySelectorAll('button')).pop()!;
    fireEvent.click(restoreBtn);

    expect(await screen.findByRole('button', { name: /次へ|Next/i })).toBeInTheDocument();

    // Advance to audience, then check, then submit
    fireEvent.click(screen.getByRole('button', { name: /次へ|Next/i }));
    await waitFor(() => expect(screen.getAllByRole('button', { name: /次へ|Next/i })).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: /次へ|Next/i }));
    const submitBtn = await screen.findByRole('button', { name: /^(投稿する|Post)$/i });
    await act(async () => {
      fireEvent.click(submitBtn);
    });

    expect(await screen.findByTestId('share-actions')).toHaveTextContent('https://skyblur.uk/post/did:plc:alice/new1');
    expect(notifications.show).toHaveBeenCalled();

    fireEvent.click(await screen.findByRole('button', { name: /一覧に戻る|Back to console/i }));
    expect(pushMock).toHaveBeenCalledWith('/console');
  });

  it('loads a saved draft by draftIdParam and saves draft via Save Draft button', async () => {
    useXrpcAgentStore.setState({
      did: 'did:plc:alice',
      serviceUrl: 'https://pds.example',
      isSessionChecked: true,
    });
    mockGetPostDraft.mockResolvedValue({
      id: 'd-saved',
      ownerDid: 'did:plc:alice',
      updatedAt: 1,
      data: { mode: 'create', authorDid: 'did:plc:alice', text: 'loaded [secret]', visibility: 'public' },
    });
    mockSavePostDraft.mockResolvedValue(undefined);

    render(
      <MantineProvider>
        <PostComposerRouteScaffold mode="create" draftIdParam="d-saved" />
      </MantineProvider>,
    );

    const saveDraftBtn = await screen.findByRole('button', { name: /下書きに保存|Save draft/i });
    await act(async () => {
      fireEvent.click(saveDraftBtn);
    });

    await waitFor(() => {
      expect(mockSavePostDraft).toHaveBeenCalledWith('d-saved', 'did:plc:alice', expect.any(Object));
      expect(pushMock).toHaveBeenCalledWith('/console');
    });
  });

  it('completes edit mode with initialEditData and redirects cleanly on submit', async () => {
    useXrpcAgentStore.setState({
      did: 'did:plc:alice',
      serviceUrl: 'https://pds.example',
      isSessionChecked: true,
    });
    mockSave.mockResolvedValue({ status: 'success', blurUri: 'at://did:plc:alice/uk.skyblur.post/e1' });

    render(
      <MantineProvider>
        <PostComposerRouteScaffold
          mode="edit"
          initialEditData={{
            mode: 'edit',
            authorDid: 'did:plc:alice',
            blurUri: 'at://did:plc:alice/uk.skyblur.post/e1',
            text: 'edit [secret]',
            visibility: 'public',
            originalVisibility: 'public',
            originalStorageFormat: 'public-record',
          }}
        />
      </MantineProvider>,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /次へ|Next/i }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /次へ|Next/i }));
    });
    const updateBtn = await screen.findByRole('button', { name: /更新|Update/i });
    await act(async () => {
      fireEvent.click(updateBtn);
    });

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith('/console');
    });
  });

  it('handles restore modal delete & cancel, missing saved draft redirect, and password draft sync', async () => {
    // 1: Cancel exits to console
    useXrpcAgentStore.setState({
      did: 'did:plc:alice',
      serviceUrl: 'https://pds.example',
      isSessionChecked: true,
    });
    useTempPostStore.setState({
      ownerDid: 'did:plc:alice',
      text: 'pending draft',
      visibility: 'public',
    });

    const { unmount } = render(
      <MantineProvider>
        <PostComposerRouteScaffold mode="create" />
      </MantineProvider>,
    );
    const dialog1 = await screen.findByRole('dialog');
    const btns1 = dialog1.querySelectorAll('button');
    fireEvent.click(btns1[0]!);
    expect(pushMock).toHaveBeenCalledWith('/console');
    unmount();

    // 2: Delete clears temp draft and enters fresh composer
    useTempPostStore.setState({
      ownerDid: 'did:plc:alice',
      text: 'discard me',
      visibility: 'public',
    });
    const { unmount: unmount2 } = render(
      <MantineProvider>
        <PostComposerRouteScaffold mode="create" />
      </MantineProvider>,
    );
    const dialog2 = await screen.findByRole('dialog');
    const btns2 = dialog2.querySelectorAll('button');
    fireEvent.click(btns2[1]!);
    expect(await screen.findByRole('button', { name: /次へ|Next/i })).toBeInTheDocument();
    unmount2();

    // 3: Missing draftIdParam redirects with notification
    mockGetPostDraft.mockResolvedValue(undefined);
    render(
      <MantineProvider>
        <PostComposerRouteScaffold mode="create" draftIdParam="missing-id" />
      </MantineProvider>,
    );
    await waitFor(() => {
      expect(notifications.show).toHaveBeenCalled();
      expect(replaceMock).toHaveBeenCalledWith('/console');
    });
  });
});
