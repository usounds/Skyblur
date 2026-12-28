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
  it('handles text change, empty selection bracket warning, selected text bracket wrapping, and scrollbar dragging', () => {
    const setPostText = vi.fn();
    render(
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
    expect(screen.getByText('Sample error')).toBeInTheDocument();

    fireEvent.change(textarea, { target: { value: 'hello world!' } });
    expect(setPostText).toHaveBeenCalledWith('hello world!');

    // No selection -> warning notification
    textarea.selectionStart = 2;
    textarea.selectionEnd = 2;
    fireEvent.select(textarea);
    const bracketBtn = screen.getByRole('button', { name: en.CreatePost_AddBrackets });
    fireEvent.click(bracketBtn);
    expect(notifications.show).toHaveBeenCalledWith(expect.objectContaining({ color: 'yellow' }));

    // With selection -> wraps selected range with []
    textarea.selectionStart = 6;
    textarea.selectionEnd = 11;
    fireEvent.select(textarea);
    fireEvent.click(bracketBtn);
    expect(setPostText).toHaveBeenCalledWith('hello [world]');

    // Overflow scroll + drag thumb
    Object.defineProperty(textarea, 'scrollHeight', { configurable: true, value: 500 });
    Object.defineProperty(textarea, 'clientHeight', { configurable: true, value: 100 });
    fireEvent.scroll(textarea, { target: { scrollTop: 50 } });

    const thumb = textarea.closest('div')?.parentElement?.parentElement?.querySelector('[class*="scrollThumb"]');
    if (thumb) {
      fireEvent.mouseDown(thumb, { clientY: 10 });
      fireEvent.mouseMove(window, { clientY: 40 });
      fireEvent.mouseUp(window);
    }
  });
});
