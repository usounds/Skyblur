// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { MantineProvider } from '@mantine/core';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ConsoleContent } from '@/app/console/ConsoleContent';
import { useModeStore } from '@/state/Mode';
import { useXrpcAgentStore } from '@/state/XrpcAgent';
import type { PostListItem } from '@/types/types';

const pushMock = vi.fn();
let capturedHandleEdit: ((item: PostListItem) => Promise<void>) | null = null;

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
}));

vi.mock('next/link', () => ({
  default: ({ children, href, ...props }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

vi.mock('@/components/login/Login', () => ({
  AuthenticationTitle: () => <div data-testid="console-login" />,
}));

vi.mock('@/components/PageLoading', () => ({
  default: () => <div data-testid="page-loading" />,
}));

vi.mock('@/components/PostList', () => ({
  PostList: ({ handleEdit }: { handleEdit: (item: PostListItem) => Promise<void> }) => {
    capturedHandleEdit = handleEdit;
    return <div data-testid="post-list" />;
  },
}));

vi.mock('@/components/post-composer/PostDraftsButton', () => ({
  PostDraftsButton: () => <div data-testid="drafts-btn" />,
}));

vi.mock('@/components/post-composer/PostComposerRouteScaffold', () => ({
  PostComposerRouteScaffold: ({ onExit }: { onExit?: () => void }) => (
    <div data-testid="inline-edit-scaffold">
      <button type="button" onClick={onExit}>Exit Inline</button>
    </div>
  ),
}));

vi.mock('@/components/post-composer/EditPostLoader', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/post-composer/EditPostLoader')>();
  return {
    ...actual,
    loadGateInitialData: vi.fn().mockResolvedValue({ threadGate: [], postGate: { allowQuote: true } }),
  };
});

vi.mock('@/components/ScopeReloginNotice', () => ({
  ScopeReloginNotice: () => null,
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
  capturedHandleEdit = null;
  useModeStore.setState({ mode: 'login' });
  useXrpcAgentStore.setState({
    did: '',
    userProf: null,
    serviceUrl: '',
    isSessionChecked: false,
  });
  vi.restoreAllMocks();
});

describe('ConsoleContent', () => {
  it('renders PageLoading, unauthenticated login screen, and authenticated console with edit flows', async () => {
    const checkSession = vi.fn().mockResolvedValue({ authenticated: false, timedOut: false });
    useXrpcAgentStore.setState({ did: '', isSessionChecked: false, checkSession });

    const { rerender } = render(
      <MantineProvider>
        <ConsoleContent />
      </MantineProvider>,
    );
    expect(screen.getByTestId('page-loading')).toBeInTheDocument();
    expect(await screen.findByTestId('console-login')).toBeInTheDocument();

    const fetchUserProf = vi.fn().mockResolvedValue(undefined);
    useXrpcAgentStore.setState({
      did: 'did:plc:console-test',
      userProf: null,
      isSessionChecked: true,
      fetchUserProf,
    });

    rerender(
      <MantineProvider>
        <ConsoleContent />
      </MantineProvider>,
    );

    await waitFor(() => {
      expect(fetchUserProf).toHaveBeenCalledOnce();
      expect(screen.getByTestId('post-list')).toBeInTheDocument();
      expect(useModeStore.getState().mode).toBe('menu');
    });

    // Regular post edit navigates to edit route
    await act(async () => {
      await capturedHandleEdit?.({
        blur: { $type: 'uk.skyblur.post', text: 'x', uri: 'at://did:plc:console-test/app.bsky.feed.post/1', createdAt: '2026-01-01', visibility: 'public' },
        blurATUri: 'at://did:plc:console-test/uk.skyblur.post/1',
        postURL: 'https://bsky.app/1',
        blurURL: 'https://skyblur.uk/1',
        modal: false,
        isDetailDisplay: false,
        isDecrypt: false,
      });
    });
    expect(pushMock).toHaveBeenCalledWith('/console/posts/did%3Aplc%3Aconsole-test/1/edit');

    // Decrypted password post opens inline scaffold and returns cleanly on exit
    await act(async () => {
      await capturedHandleEdit?.({
        blur: { $type: 'uk.skyblur.post', text: 'secret', uri: 'at://did:plc:console-test/app.bsky.feed.post/2', createdAt: '2026-01-01', visibility: 'password' },
        blurATUri: 'at://did:plc:console-test/uk.skyblur.post/2',
        blurCid: 'cid-2',
        postURL: 'https://bsky.app/2',
        blurURL: 'https://skyblur.uk/2',
        modal: false,
        isDetailDisplay: false,
        isDecrypt: true,
        encryptKey: 'pw',
      });
    });
    expect(await screen.findByTestId('inline-edit-scaffold')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Exit Inline' }));
    expect(screen.getByTestId('post-list')).toBeInTheDocument();
  });
});
