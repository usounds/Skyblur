// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { MantineProvider } from '@mantine/core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import URLCopyButton from '../URLCopyButton';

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

describe('URLCopyButton', () => {
  it('copies the target URL to the clipboard when clicked', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    render(
      <MantineProvider>
        <URLCopyButton url="https://skyblur.uk/profile/did:plc:test" />
      </MantineProvider>,
    );

    const buttons = screen.getAllByRole('button');
    fireEvent.click(buttons[1]!);
    expect(writeText).toHaveBeenCalledWith('https://skyblur.uk/profile/did:plc:test');
  });
});
