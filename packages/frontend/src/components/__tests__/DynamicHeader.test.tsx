// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { MantineProvider } from '@mantine/core';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import DynamicHeader from '../DynamicHeader';
import { useXrpcAgentStore } from '@/state/XrpcAgent';

vi.mock('next/navigation', () => ({
  usePathname: () => '/console',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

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
  useXrpcAgentStore.setState({
    did: '',
    userProf: null,
    isSessionChecked: false,
  });
  vi.restoreAllMocks();
});

describe('DynamicHeader', () => {
  it('syncs session on protected routes and fetches missing profile when checked', async () => {
    const checkSession = vi.fn().mockResolvedValue({ authenticated: true, timedOut: false });
    const fetchUserProf = vi.fn().mockResolvedValue(undefined);
    useXrpcAgentStore.setState({
      did: 'did:plc:header-test',
      userProf: null,
      isSessionChecked: false,
      checkSession,
      fetchUserProf,
    });

    const { rerender } = render(
      <MantineProvider>
        <DynamicHeader />
      </MantineProvider>,
    );

    await waitFor(() => {
      expect(checkSession).toHaveBeenCalledOnce();
    });

    useXrpcAgentStore.setState({ isSessionChecked: true });
    rerender(
      <MantineProvider>
        <DynamicHeader />
      </MantineProvider>,
    );

    await waitFor(() => {
      expect(fetchUserProf).toHaveBeenCalledOnce();
    });
  });
});
