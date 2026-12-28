// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { MantineProvider } from '@mantine/core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { EditPostLoader } from '../EditPostLoader';
import { useXrpcAgentStore } from '@/state/XrpcAgent';

vi.mock('@mantine/notifications', () => ({
  notifications: { show: vi.fn(), hide: vi.fn() },
}));

vi.mock('../PasswordUnlockGate', () => ({
  PasswordUnlockGate: ({ onUnlocked }: { onUnlocked: (u: { text: string; additional: string; password: string }) => void }) => (
    <button type="button" onClick={() => onUnlocked({ text: 'unlocked [pw]', additional: 'add', password: 'secret' })}>
      Unlock Mock
    </button>
  ),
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
  useXrpcAgentStore.setState({
    did: '',
    isSessionChecked: false,
    agent: {} as never,
    apiProxyAgent: {} as never,
  });
  vi.restoreAllMocks();
});

describe('EditPostLoader component', () => {
  it('shows errors for invalid route params, logged-out state, and mismatched account', async () => {
    useXrpcAgentStore.setState({ did: '', isSessionChecked: true });
    const { rerender } = render(
      <MantineProvider>
        <EditPostLoader did="bad-did" rkey="r1">{() => <div />}</EditPostLoader>
      </MantineProvider>,
    );
    expect(await screen.findByRole('alert')).toBeInTheDocument();

    rerender(
      <MantineProvider>
        <EditPostLoader did="did:plc:alice" rkey="r1">{() => <div />}</EditPostLoader>
      </MantineProvider>,
    );
    expect(await screen.findByRole('alert')).toBeInTheDocument();

    useXrpcAgentStore.setState({ did: 'did:plc:bob', isSessionChecked: true });
    rerender(
      <MantineProvider>
        <EditPostLoader did="did:plc:alice" rkey="r1">{() => <div />}</EditPostLoader>
      </MantineProvider>,
    );
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('loads public post, password unlock flow, and restricted post variants', async () => {
    const get = vi
      .fn()
      // 1: public record + threadgate/postgate 404
      .mockResolvedValueOnce({
        ok: true,
        data: {
          cid: 'bafypub',
          value: { $type: 'uk.skyblur.post', text: 'pub [post]', visibility: 'public', uri: 'at://did:plc:alice/app.bsky.feed.post/1', createdAt: '2026-01-01T00:00:00Z' },
        },
      })
      .mockResolvedValueOnce({ ok: false, status: 400, data: { error: 'RecordNotFound' } })
      .mockResolvedValueOnce({ ok: false, status: 400, data: { error: 'RecordNotFound' } })
      // 2: password record + gates
      .mockResolvedValueOnce({
        ok: true,
        data: {
          cid: 'bafypw',
          value: { $type: 'uk.skyblur.post', text: '○○○', visibility: 'password', encryptBody: { ref: { $link: 'bafyenc' } }, uri: 'at://did:plc:alice/app.bsky.feed.post/2', createdAt: '2026-01-01T00:00:00Z' },
        },
      })
      .mockResolvedValueOnce({ ok: false, status: 400, data: { error: 'RecordNotFound' } })
      .mockResolvedValueOnce({ ok: false, status: 400, data: { error: 'RecordNotFound' } })
      // 3: restricted record + gates
      .mockResolvedValueOnce({
        ok: true,
        data: {
          cid: 'bafyrest',
          value: { $type: 'uk.skyblur.post', text: '○○', visibility: 'followers', uri: 'at://did:plc:alice/app.bsky.feed.post/3', createdAt: '2026-01-01T00:00:00Z' },
        },
      })
      .mockResolvedValueOnce({ ok: false, status: 400, data: { error: 'RecordNotFound' } })
      .mockResolvedValueOnce({ ok: false, status: 400, data: { error: 'RecordNotFound' } });

    const apiProxyPost = vi.fn().mockResolvedValueOnce({
      ok: true,
      data: { text: 'unmasked restricted', additional: 'extra' },
    });

    useXrpcAgentStore.setState({
      did: 'did:plc:alice',
      isSessionChecked: true,
      agent: { get } as never,
      apiProxyAgent: { post: apiProxyPost } as never,
    });

    const { rerender } = render(
      <MantineProvider>
        <EditPostLoader did="did:plc:alice" rkey="1">
          {(data) => <div data-testid="loaded-text">{data.text}</div>}
        </EditPostLoader>
      </MantineProvider>,
    );
    expect(await screen.findByTestId('loaded-text')).toHaveTextContent('pub [post]');

    rerender(
      <MantineProvider>
        <EditPostLoader did="did:plc:alice" rkey="2">
          {(data) => <div data-testid="loaded-text">{data.text}</div>}
        </EditPostLoader>
      </MantineProvider>,
    );
    const unlockBtn = await screen.findByRole('button', { name: 'Unlock Mock' });
    fireEvent.click(unlockBtn);
    expect(await screen.findByTestId('loaded-text')).toHaveTextContent('unlocked [pw]');

    rerender(
      <MantineProvider>
        <EditPostLoader did="did:plc:alice" rkey="3">
          {(data) => <div data-testid="loaded-text">{data.text}</div>}
        </EditPostLoader>
      </MantineProvider>,
    );
    expect(await screen.findByTestId('loaded-text')).toHaveTextContent('unmasked restricted');
  });

  it('shows errors when record fetch, validation, or restricted content fails', async () => {
    const get = vi
      .fn()
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: true, data: { value: { $type: 'invalid' } } })
      .mockResolvedValueOnce({ ok: true, data: { value: { $type: 'uk.skyblur.post', text: '○○', visibility: 'password' } } })
      .mockResolvedValueOnce({ ok: true, data: { value: { $type: 'uk.skyblur.post', text: '○○', visibility: 'followers' } } })
      .mockResolvedValueOnce({ ok: false, status: 400, data: { error: 'RecordNotFound' } })
      .mockResolvedValueOnce({ ok: false, status: 400, data: { error: 'RecordNotFound' } });

    const apiProxyPost = vi.fn().mockResolvedValueOnce({ ok: true, data: { text: '', errorCode: 'NotFollower' } });

    useXrpcAgentStore.setState({
      did: 'did:plc:alice',
      isSessionChecked: true,
      agent: { get } as never,
      apiProxyAgent: { post: apiProxyPost } as never,
    });

    const { rerender } = render(
      <MantineProvider>
        <EditPostLoader did="did:plc:alice" rkey="err1">{() => <div />}</EditPostLoader>
      </MantineProvider>,
    );
    expect(await screen.findByRole('alert')).toBeInTheDocument();

    for (const rkey of ['err2', 'err3', 'err4']) {
      rerender(
        <MantineProvider>
          <EditPostLoader did="did:plc:alice" rkey={rkey}>{() => <div />}</EditPostLoader>
        </MantineProvider>,
      );
      await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    }
  });
});
