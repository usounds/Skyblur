// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { MantineProvider } from '@mantine/core';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { OwnedListPicker } from '../OwnedListPicker';
import * as listVisibility from '@/logic/listVisibility';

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
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('OwnedListPicker', () => {
  it('retries on transient failure, shows error and retry button, then renders searchable lists', async () => {
    vi.useFakeTimers();
    const lists = Array.from({ length: 7 }, (_, i) => ({
      uri: `at://did:plc:alice/app.bsky.graph.list/l${i}`,
      name: `List ${i}`,
      description: `Description ${i}`,
      memberCount: i + 1,
    }));

    const fetchSpy = vi
      .spyOn(listVisibility, 'fetchOwnedLists')
      .mockRejectedValueOnce(new Error('t1'))
      .mockRejectedValueOnce(new Error('t2'))
      .mockResolvedValueOnce(lists);
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const onChange = vi.fn();
    render(
      <MantineProvider>
        <OwnedListPicker did="did:plc:alice" agent={{} as never} onChange={onChange} value={lists[0]!.uri} />
      </MantineProvider>,
    );

    await act(async () => {
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(1100);
      await Promise.resolve();
    });

    vi.useRealTimers();
    expect(await screen.findByRole('button', { name: /再試行|Retry/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /再試行|Retry/i }));
    expect(await screen.findByText('List 6')).toBeInTheDocument();

    const searchInput = screen.getByRole('textbox');
    fireEvent.change(searchInput, { target: { value: 'List 6' } });
    expect(screen.queryByText('List 0')).not.toBeInTheDocument();
    expect(screen.getByText('List 6')).toBeInTheDocument();

    fireEvent.keyDown(screen.getByText('List 6').closest('button')!, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ name: 'List 6' }));
  });
});
