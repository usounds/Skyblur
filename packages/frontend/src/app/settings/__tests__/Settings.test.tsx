// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { MantineProvider } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import Settings from '../main';
import { useXrpcAgentStore } from '@/state/XrpcAgent';

const pushMock = vi.fn();
const mockGetPreferenceFromClient = vi.fn();
const mockCompressImage = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('next/link', () => ({
  default: ({ children, href, ...props }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

vi.mock('@mantine/notifications', () => ({
  notifications: { show: vi.fn(), clean: vi.fn() },
}));

vi.mock('@/components/Loading', () => ({ default: () => <div data-testid="loading" /> }));
vi.mock('@/components/URLCopyButton', () => ({ default: ({ url }: { url: string }) => <div data-testid="copy-url">{url}</div> }));

vi.mock('@/logic/HandleBluesky', () => ({
  getPreferenceFromClient: (...args: unknown[]) => mockGetPreferenceFromClient(...args),
}));

vi.mock('@/logic/ImageCompression', () => ({
  compressImage: (...args: unknown[]) => mockCompressImage(...args),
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
  mockGetPreferenceFromClient.mockReset();
  mockCompressImage.mockReset();
  useXrpcAgentStore.setState({ did: '', agent: undefined, serviceUrl: '', isSessionChecked: false, userProf: null });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Settings', () => {
  it('redirects home when session check completes without a DID', async () => {
    useXrpcAgentStore.setState({ did: '', isSessionChecked: true });
    render(
      <MantineProvider>
        <Settings />
      </MantineProvider>,
    );
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/'));
  });

  it('loads empty preferences/feed, enables MyPage + CustomFeed with avatar compression, and saves', async () => {
    mockGetPreferenceFromClient.mockResolvedValue(null);
    const agentGet = vi.fn().mockResolvedValue({ ok: false, data: { error: 'RecordNotFound' } });
    const agentPost = vi.fn().mockResolvedValue({ ok: true, data: { blob: { ref: { $link: 'bafyavatar' } } } });
    mockCompressImage.mockImplementation(async (f: File) => f);
    vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:avatar'), revokeObjectURL: vi.fn() });

    useXrpcAgentStore.setState({
      did: 'did:plc:alice',
      serviceUrl: 'https://pds.example',
      isSessionChecked: true,
      userProf: { displayName: 'Alice' } as never,
      agent: { get: agentGet, post: agentPost } as never,
    });

    const { container } = render(
      <MantineProvider>
        <Settings />
      </MantineProvider>,
    );

    const switches = await screen.findAllByRole('switch');
    fireEvent.click(switches[0]!);
    fireEvent.click(switches[1]!);

    const textboxes = screen.getAllByRole('textbox');
    fireEvent.change(textboxes[0]!, { target: { value: 'My bio' } });
    fireEvent.change(textboxes[1]!, { target: { value: 'My Feed' } });
    fireEvent.change(textboxes[2]!, { target: { value: 'Feed desc' } });

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    // Reject invalid extension first
    fireEvent.change(fileInput, { target: { files: [new File(['x'], 'bad.gif', { type: 'image/gif' })] } });
    // Upload valid oversized png (triggers compression)
    const bigPng = new File([new Uint8Array(950 * 1024)], 'avatar.png', { type: 'image/png' });
    Object.defineProperty(bigPng, 'arrayBuffer', { value: async () => new ArrayBuffer(8) });
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [bigPng] } });
    });

    const saveBtn = screen.getByRole('button', { name: /保存|Save/i });
    await act(async () => {
      fireEvent.click(saveBtn);
    });

    await waitFor(() => {
      expect(agentPost).toHaveBeenCalledWith('com.atproto.repo.uploadBlob', expect.any(Object));
      expect(agentPost).toHaveBeenCalledWith('com.atproto.repo.applyWrites', expect.any(Object));
      expect(notifications.clean).toHaveBeenCalled();
      expect(pushMock).toHaveBeenCalledWith('/console');
    });
  });

  it('loads existing MyPage + CustomFeed, deletes custom feed when toggled off, and handles save errors', async () => {
    mockGetPreferenceFromClient.mockResolvedValue({
      myPage: { isUseMyPage: true, description: 'Existing bio' },
    });
    const agentGet = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        value: {
          displayName: 'Existing Feed',
          description: 'Desc',
          avatar: { ref: { $link: 'bafyexisting' } },
        },
      },
    });
    const agentPost = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 400, data: { error: 'ApplyFailed', message: 'bad write' } })
      .mockResolvedValueOnce({ ok: true, data: {} });

    useXrpcAgentStore.setState({
      did: 'did:plc:alice',
      serviceUrl: 'https://pds.example',
      isSessionChecked: true,
      agent: { get: agentGet, post: agentPost } as never,
    });

    render(
      <MantineProvider>
        <Settings />
      </MantineProvider>,
    );

    const switches = await screen.findAllByRole('switch');
    // Toggle custom feed OFF to test delete path
    fireEvent.click(switches[1]!);

    const saveBtn = screen.getByRole('button', { name: /保存|Save/i });
    await act(async () => {
      fireEvent.click(saveBtn);
    });

    expect(await screen.findByText(/Error:/)).toBeInTheDocument();

    // Retry save cleanly
    await act(async () => {
      fireEvent.click(saveBtn);
    });
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/console'));
  });
});
