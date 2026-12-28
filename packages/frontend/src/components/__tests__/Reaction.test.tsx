// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { MantineProvider } from '@mantine/core';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import Reaction from '../Reaction';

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
  vi.restoreAllMocks();
});

describe('Reaction', () => {
  it('fetches constellation reaction counts on mount', async () => {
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

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });
});
