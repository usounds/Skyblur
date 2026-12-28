// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { MantineProvider } from '@mantine/core';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { StartButton } from '../StartButton';
import { useXrpcAgentStore } from '@/state/XrpcAgent';

const pushMock = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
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
  useXrpcAgentStore.setState({ did: '', isSessionChecked: false });
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('StartButton', () => {
  it('navigates to console or opens login modal once session is checked', async () => {
    const setIsLoginModalOpened = vi.fn();
    useXrpcAgentStore.setState({
      did: 'did:plc:alice',
      isSessionChecked: true,
      setIsLoginModalOpened,
    });

    const { rerender } = render(
      <MantineProvider>
        <StartButton initialLocale="en" />
      </MantineProvider>,
    );

    fireEvent.click(screen.getByTestId('home-start-button'));
    expect(pushMock).toHaveBeenCalledWith('/console');

    useXrpcAgentStore.setState({ did: '', isSessionChecked: true });
    rerender(
      <MantineProvider>
        <StartButton initialLocale="ja" />
      </MantineProvider>,
    );
    fireEvent.click(screen.getByTestId('home-start-button'));
    expect(setIsLoginModalOpened).toHaveBeenCalledWith(true);
  });

  it('shows session restore modal while pending and handles result, close, and rejection', async () => {
    let resolveCheck!: (val: { authenticated: boolean; did?: string; timedOut: boolean }) => void;
    const checkSession = vi
      .fn()
      .mockResolvedValueOnce({ authenticated: false, timedOut: false })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveCheck = resolve;
          }),
      )
      .mockRejectedValueOnce(new Error('network down'));
    const setIsLoginModalOpened = vi.fn();

    useXrpcAgentStore.setState({
      did: '',
      isSessionChecked: false,
      checkSession,
      setIsLoginModalOpened,
    });

    vi.spyOn(console, 'error').mockImplementation(() => {});

    render(
      <MantineProvider>
        <StartButton initialLocale="en" />
      </MantineProvider>,
    );

    await waitFor(() => expect(checkSession).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByTestId('home-start-button'));
    expect(await screen.findByRole('status', {}, { timeout: 1000 })).toBeInTheDocument();

    await act(async () => {
      resolveCheck({ authenticated: true, did: 'did:plc:alice', timedOut: false });
      await Promise.resolve();
    });
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/console'));

    fireEvent.click(screen.getByTestId('home-start-button'));
    await waitFor(() => expect(setIsLoginModalOpened).toHaveBeenCalledWith(true));
  });

  it('cancels pending restore modal cleanly on Escape', async () => {
    const checkSession = vi
      .fn()
      .mockResolvedValueOnce({ authenticated: false, timedOut: false })
      .mockImplementation(() => new Promise(() => {}));
    useXrpcAgentStore.setState({ did: '', isSessionChecked: false, checkSession });

    render(
      <MantineProvider>
        <StartButton initialLocale="en" />
      </MantineProvider>,
    );

    await waitFor(() => expect(checkSession).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByTestId('home-start-button'));
    expect(await screen.findByRole('status', {}, { timeout: 1000 })).toBeInTheDocument();

    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });
  });
});
