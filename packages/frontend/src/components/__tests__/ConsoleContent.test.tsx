// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { MantineProvider } from '@mantine/core';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ConsoleContent } from '@/app/console/ConsoleContent';
import { useXrpcAgentStore } from '@/state/XrpcAgent';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock('@/components/PostList', () => ({
  PostList: () => null,
}));

vi.mock('@/components/post-composer/PostDraftsButton', () => ({
  PostDraftsButton: () => null,
}));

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
  useXrpcAgentStore.setState({
    did: '',
    userProf: null,
    isSessionChecked: false,
  });
  vi.restoreAllMocks();
});

describe('ConsoleContent', () => {
  it('fetches missing user profile after authenticated session check', async () => {
    const fetchUserProf = vi.fn().mockResolvedValue(undefined);
    useXrpcAgentStore.setState({
      did: 'did:plc:console-test',
      userProf: null,
      isSessionChecked: true,
      fetchUserProf,
    });

    render(
      <MantineProvider>
        <ConsoleContent />
      </MantineProvider>,
    );

    await waitFor(() => {
      expect(fetchUserProf).toHaveBeenCalledOnce();
    });
  });
});
