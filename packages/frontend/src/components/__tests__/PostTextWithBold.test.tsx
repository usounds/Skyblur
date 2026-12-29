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

  it('escapes HTML/XSS payloads, ignores non-http URLs, and secures links', () => {
    const payload = '<img src="x" onerror="alert(1)"><script>alert(1)</script> javascript:alert(1) https://skyblur.uk/?a=1&b=2';
    const { container } = render(
      <PostTextWithBold postText={payload} isValidateBrackets={false} isMask={null} />,
    );

    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
    expect(container.textContent).toContain('<img src="x" onerror="alert(1)">');
    expect(container.textContent).toContain('<script>alert(1)</script>');

    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', 'https://skyblur.uk/?a=1&b=2');
    expect(links[0]).toHaveAttribute('target', '_blank');
    expect(links[0]).toHaveAttribute('rel', 'noopener noreferrer');
    expect(links[0]).toHaveClass('text-blue-700');
  });

  it('handles bracketed URLs when unmasked and masked', () => {
    const { rerender, container } = render(
      <PostTextWithBold postText="check [https://skyblur.uk/secret] now" isValidateBrackets={false} isMask={null} />,
    );
    const strong = container.querySelector('strong');
    expect(strong).not.toBeNull();
    expect(strong?.querySelector('a')).toHaveAttribute('href', 'https://skyblur.uk/secret');
    expect(strong?.querySelector('a')).toHaveAttribute('rel', 'noopener noreferrer');

    rerender(
      <PostTextWithBold postText="check [https://skyblur.uk/secret] now" isValidateBrackets={false} isMask="○" />,
    );
    expect(container.querySelector('a')).toBeNull();
    expect(container.querySelector('strong')).toBeNull();
    expect(container.textContent).toBe(`check ${'○'.repeat('https://skyblur.uk/secret'.length)} now`);
  });
});
