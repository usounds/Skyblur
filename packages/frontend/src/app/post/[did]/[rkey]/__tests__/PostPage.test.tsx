// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { MantineProvider } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import PostPage from '../main';
import { useXrpcAgentStore } from '@/state/XrpcAgent';

const mockGetPreference = vi.fn();

vi.mock('next/navigation', () => ({
  useParams: () => ({ did: 'did%3Aplc%3Aalice', rkey: 'rkey1' }),
}));

vi.mock('next/link', () => ({
  default: ({ children, href, ...props }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

vi.mock('@mantine/notifications', () => ({
  notifications: { show: vi.fn(), hide: vi.fn(), updateState: vi.fn() },
  notificationsStore: {},
}));

vi.mock('@/logic/HandleBluesky', () => ({
  getPreference: (...args: unknown[]) => mockGetPreference(...args),
}));

vi.mock('@/components/Avatar', () => ({
  Avatar: ({ href }: { href: string }) => <a data-testid="post-avatar" href={href}>avatar</a>,
}));

vi.mock('@/components/PostTextWithBold', () => ({
  default: ({ postText }: { postText: string }) => <div data-testid="post-body">{postText}</div>,
}));

vi.mock('@/components/Reaction', () => ({
  default: () => <div data-testid="post-reaction" />,
}));

vi.mock('@/components/Loading', () => ({ default: () => <div data-testid="loading" /> }));
vi.mock('@/components/PostLoading', () => ({
  default: () => <div />,
  AvatarLoading: () => <div data-testid="avatar-loading" />,
  PostBodyLoading: () => <div data-testid="body-loading" />,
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

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  mockGetPreference.mockReset();
  useXrpcAgentStore.setState({
    did: '',
    isSessionChecked: false,
    publicAgent: { get: vi.fn().mockResolvedValue({ ok: false }) } as never,
    apiProxyAgent: { post: vi.fn() } as never,
  });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('PostPage', () => {
  it('renders public post, profile link when MyPage is enabled, and additional text', async () => {
    mockGetPreference.mockResolvedValue({ myPage: { isUseMyPage: true } });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json({
          text: 'hello [world]',
          additional: 'extra note',
          createdAt: '2026-01-01T00:00:00Z',
          visibility: 'public',
        }),
      ),
    );
    useXrpcAgentStore.setState({
      isSessionChecked: true,
      did: '',
      publicAgent: {
        get: vi.fn().mockResolvedValue({ ok: true, data: { did: 'did:plc:alice', handle: 'alice.bsky.social' } }),
      } as never,
    });

    render(
      <MantineProvider>
        <PostPage />
      </MantineProvider>,
    );

    expect(await screen.findByText('hello [world]')).toBeInTheDocument();
    expect(screen.getByText('extra note')).toBeInTheDocument();
    expect(screen.getByTestId('post-visibility-badge')).toHaveAttribute('data-tone', 'public');
    expect(screen.getByTestId('post-avatar')).toHaveAttribute('href', expect.stringContaining('/profile/did:plc:alice'));
  });

  it('handles password-protected posts, validation, failed unlock, and successful unlock', async () => {
    mockGetPreference.mockResolvedValue(null);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          text: '○○○',
          additional: '',
          errorCode: 'PasswordRequired',
          encryptCid: 'bafycid1',
          visibility: 'password',
        }),
      )
      .mockResolvedValueOnce(Response.json({ error: 'Wrong' }, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ text: 'unlocked!', additional: 'secret add', visibility: 'password' }));
    vi.stubGlobal('fetch', fetchMock);
    useXrpcAgentStore.setState({
      isSessionChecked: true,
      did: '',
      publicAgent: { get: vi.fn().mockResolvedValue({ ok: false }) } as never,
    });

    render(
      <MantineProvider>
        <PostPage />
      </MantineProvider>,
    );

    const unlockBtn = await screen.findByRole('button', { name: /解除|Unlock/i });
    expect(screen.getByTestId('post-visibility-badge')).toHaveAttribute('data-tone', 'password');

    // Empty password triggers notification
    fireEvent.click(unlockBtn);
    expect(notifications.show).toHaveBeenCalled();

    // Invalid password triggers 403 error notification
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'wrong-pass' } });
    await act(async () => {
      fireEvent.click(unlockBtn);
    });
    await waitFor(() =>
      expect(notifications.show).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'post-unlock-rkey1', color: 'red' }),
      ),
    );

    // Valid password unlocks content
    fireEvent.change(input, { target: { value: 'good-pass' } });
    await act(async () => {
      fireEvent.click(unlockBtn);
    });
    expect(await screen.findByText('unlocked!')).toBeInTheDocument();
  });

  it('renders restricted login notices and performs authenticated proxy refetch when logged in', async () => {
    mockGetPreference.mockResolvedValue(null);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json({
          text: '○○○○',
          additional: '',
          errorCode: 'AuthRequired',
          visibility: 'followers',
        }),
      ),
    );
    const setIsLoginModalOpened = vi.fn();
    const apiProxyPost = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      data: { text: 'member secret', additional: '', visibility: 'followers' },
    });

    useXrpcAgentStore.setState({
      isSessionChecked: true,
      did: '',
      setIsLoginModalOpened,
      publicAgent: { get: vi.fn().mockResolvedValue({ ok: false }) } as never,
      apiProxyAgent: { post: apiProxyPost } as never,
    });

    const { rerender } = render(
      <MantineProvider>
        <PostPage />
      </MantineProvider>,
    );

    const loginBtn = await screen.findByRole('button', { name: /ログイン|Login/i });
    fireEvent.click(loginBtn);
    expect(setIsLoginModalOpened).toHaveBeenCalledWith(true);

    // Log in and trigger authenticated refetch
    useXrpcAgentStore.setState({ did: 'did:plc:viewer' });
    rerender(
      <MantineProvider>
        <PostPage />
      </MantineProvider>,
    );

    expect(await screen.findByText('member secret')).toBeInTheDocument();
    expect(apiProxyPost).toHaveBeenCalledWith('uk.skyblur.post.getPost', expect.any(Object));
  });

  it('handles restricted error codes across visibility variants and fetch failure', async () => {
    mockGetPreference.mockResolvedValue(null);
    const codes = [
      ['NotFollower', 'followers'],
      ['NotFollowing', 'following'],
      ['NotMutual', 'mutual'],
      ['NotListMember', 'list'],
      ['ListMembershipCheckFailed', 'list'],
      ['ContentMissing', 'UNKNOWN'],
      ['OtherError', 'login'],
    ] as const;

    for (const [errorCode, visibility] of codes) {
      const fetchMock = vi.fn().mockResolvedValueOnce(
        Response.json({ text: '○○', additional: '', errorCode, visibility }),
      );
      vi.stubGlobal('fetch', fetchMock);
      useXrpcAgentStore.setState({
        isSessionChecked: true,
        did: 'did:plc:viewer',
        publicAgent: { get: vi.fn().mockResolvedValue({ ok: false }) } as never,
        apiProxyAgent: { post: vi.fn().mockResolvedValue({ ok: true, status: 200, data: { text: '○○', additional: '', errorCode, visibility } }) } as never,
      });

      render(
        <MantineProvider>
          <PostPage />
        </MantineProvider>,
      );

      await waitFor(() => expect(fetchMock).toHaveBeenCalled());
      cleanup();
    }

    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) }));
    useXrpcAgentStore.setState({ isSessionChecked: true, did: '' });
    render(
      <MantineProvider>
        <PostPage />
      </MantineProvider>,
    );
    expect(await screen.findByText('Get Post Failed.')).toBeInTheDocument();
  });
});
