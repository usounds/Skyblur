// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { MantineProvider } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ShareActions } from '../ShareActions';

vi.mock('@mantine/notifications', () => ({
  notifications: { show: vi.fn() },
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
  vi.restoreAllMocks();
});

describe('ShareActions component', () => {
  it('renders X link and copies URL via clipboard API and execCommand fallback', async () => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });

    const { rerender } = render(
      <MantineProvider>
        <ShareActions url="https://skyblur.uk/post/1" text="hello" compact />
      </MantineProvider>,
    );

    const xLink = screen.getAllByRole('link')[0];
    expect(xLink).toHaveAttribute('href', expect.stringContaining('twitter.com/intent/tweet'));

    const copyBtn = screen.getByRole('button');
    fireEvent.click(copyBtn);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('https://skyblur.uk/post/1'));
    expect(notifications.show).toHaveBeenCalled();

    // Fallback execCommand when clipboard absent
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    const execCommand = vi.fn().mockReturnValue(true);
    Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand });
    rerender(
      <MantineProvider>
        <ShareActions url="https://skyblur.uk/post/2" text="world" />
      </MantineProvider>,
    );
    fireEvent.click(screen.getByRole('button'));
    await waitFor(() => expect(execCommand).toHaveBeenCalledWith('copy'));
  });

  it('uses native navigator.share when supported and ignores AbortError', async () => {
    const share = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new DOMException('cancel', 'AbortError'))
      .mockRejectedValueOnce(new Error('share boom'));
    Object.defineProperty(navigator, 'share', { configurable: true, value: share });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    render(
      <MantineProvider>
        <ShareActions url="https://skyblur.uk/post/3" text="hi" title="Skyblur" />
      </MantineProvider>,
    );

    const shareBtn = screen.getAllByRole('button')[0]!;
    fireEvent.click(shareBtn);
    fireEvent.click(shareBtn);
    fireEvent.click(shareBtn);

    await waitFor(() => expect(share).toHaveBeenCalledTimes(3));
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });
});
