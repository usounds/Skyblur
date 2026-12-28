// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { MantineProvider } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import AutoResizeTextArea from '../AutoResizeTextArea';
import en from '@/locales/en';

vi.mock('@mantine/notifications', () => ({
  notifications: { show: vi.fn() },
}));

beforeAll(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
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

describe('AutoResizeTextArea', () => {
  it('handles text change, bracket wrapping, auto-resize overflow, and disabled state without custom scrollbar DOM', () => {
    const setPostText = vi.fn();
    const { rerender } = render(
      <MantineProvider>
        <AutoResizeTextArea
          text="hello world"
          setPostText={setPostText}
          disabled={false}
          placeHolder="Write here"
          locale={en}
          max={300}
          isEnableBrackets={true}
          error="Sample error"
        />
      </MantineProvider>,
    );

    const textarea = screen.getByPlaceholderText('Write here') as HTMLTextAreaElement;
    expect(screen.getByText('11/300')).toBeInTheDocument();
    expect(screen.getByText('Sample error')).toBeInTheDocument();
    expect(document.querySelector('[class*="scrollThumb"], [class*="scrollTrack"]')).toBeNull();

    fireEvent.change(textarea, { target: { value: 'hello world!' } });
    expect(setPostText).toHaveBeenCalledWith('hello world!');

    // No selection -> warning notification
    textarea.selectionStart = 2;
    textarea.selectionEnd = 2;
    const bracketBtn = screen.getByRole('button', { name: en.CreatePost_AddBrackets });
    fireEvent.click(bracketBtn);
    expect(notifications.show).toHaveBeenCalledWith(expect.objectContaining({ color: 'yellow' }));

    // With selection -> wraps selected range with []
    textarea.selectionStart = 6;
    textarea.selectionEnd = 11;
    fireEvent.click(bracketBtn);
    expect(setPostText).toHaveBeenCalledWith('hello [world]');

    // Under 400px -> expands cleanly with overflow hidden
    Object.defineProperty(textarea, 'scrollHeight', { configurable: true, value: 120 });
    rerender(
      <MantineProvider>
        <AutoResizeTextArea
          text="line1\nline2"
          setPostText={setPostText}
          disabled={false}
          placeHolder="Write here"
          locale={en}
          max={300}
          isEnableBrackets={true}
        />
      </MantineProvider>,
    );
    expect(textarea.style.height).toBe('120px');
    expect(textarea.style.overflowY).toBe('hidden');

    // Over 400px -> caps at 400px and enables native scrolling
    Object.defineProperty(textarea, 'scrollHeight', { configurable: true, value: 520 });
    rerender(
      <MantineProvider>
        <AutoResizeTextArea
          text="line1\nline2\nlong"
          setPostText={setPostText}
          disabled={false}
          placeHolder="Write here"
          locale={en}
          max={300}
          isEnableBrackets={false}
        />
      </MantineProvider>,
    );
    expect(textarea.style.height).toBe('400px');
    expect(textarea.style.overflowY).toBe('auto');

    // Disabled state hides character counter
    rerender(
      <MantineProvider>
        <AutoResizeTextArea
          text="locked"
          setPostText={setPostText}
          disabled={true}
          placeHolder="Write here"
          locale={en}
          max={300}
          isEnableBrackets={false}
        />
      </MantineProvider>,
    );
    expect(textarea).toBeDisabled();
    expect(screen.queryByText('6/300')).not.toBeInTheDocument();
  });
});
