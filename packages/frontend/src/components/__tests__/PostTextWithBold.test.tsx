// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PostTextWithBold from '../PostTextWithBold';

describe('PostTextWithBold', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders bold tags, capped masks, bracket validation cleanup, and links', () => {
    const { rerender, container } = render(
      <PostTextWithBold postText="Hello [secret] https://skyblur.uk" isValidateBrackets={false} isMask={null} />,
    );
    expect(container.querySelector('strong')?.textContent).toBe('secret');
    expect(screen.getByRole('link')).toHaveAttribute('href', 'https://skyblur.uk');

    rerender(
      <PostTextWithBold
        postText={`[${'a'.repeat(50)}]`}
        isValidateBrackets={false}
        isMask="○"
      />,
    );
    expect(container.textContent).toBe('○'.repeat(35));

    vi.spyOn(console, 'log').mockImplementation(() => {});
    rerender(
      <PostTextWithBold postText="bad [nested [text]" isValidateBrackets={true} isMask={null} />,
    );
    expect(container.textContent).toBe('bad nested text');
    expect(container.querySelector('strong')).toBeNull();
  });
});
