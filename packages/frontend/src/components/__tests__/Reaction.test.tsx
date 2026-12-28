// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { MantineProvider } from '@mantine/core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import Reaction from '../Reaction';
import { useViewerStore } from '@/state/Viewer';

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
  useViewerStore.setState({ isHideReactions: false });
  vi.restoreAllMocks();
});

describe('Reaction', () => {
  it('fetches reaction counts and toggles visibility via an accessible Mantine button', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ total: 2 }))
      .mockResolvedValueOnce(Response.json({
        links: {
          'app.bsky.feed.repost': { '.subject.uri': { records: 3 } },
          'app.bsky.feed.like': { '.subject.uri': { records: 5 } },
          'app.bsky.feed.post': { '.embed.record.uri': { records: 1 } },
        },
      }));

    render(
      <MantineProvider>
        <Reaction
          atUriPost="at://did:plc:user/app.bsky.feed.post/123"
          atUriBlur="at://did:plc:user/uk.skyblur.post/123"
        />
      </MantineProvider>,
    );

    const button = screen.getByRole('button');
    expect(button).toHaveAttribute('data-testid', 'post-reactions');

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(screen.getByText('2')).toBeInTheDocument();
      expect(screen.getByText('4')).toBeInTheDocument();
      expect(screen.getByText('5')).toBeInTheDocument();
    });

    fireEvent.click(button);
    expect(useViewerStore.getState().isHideReactions).toBe(true);
    expect(screen.queryByText('5')).not.toBeInTheDocument();

    fireEvent.click(button);
    expect(useViewerStore.getState().isHideReactions).toBe(false);
    expect(screen.getByText('5')).toBeInTheDocument();
  });

  it('handles upstream fetch failures without throwing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('err', { status: 500 }));

    render(
      <MantineProvider>
        <Reaction
          atUriPost="at://did:plc:user/app.bsky.feed.post/123"
          atUriBlur="at://did:plc:user/uk.skyblur.post/123"
        />
      </MantineProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('post-reactions').querySelector('.mantine-Loader-root')).toBeNull();
    });
  });
});
