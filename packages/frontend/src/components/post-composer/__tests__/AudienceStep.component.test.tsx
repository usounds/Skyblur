// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { MantineProvider } from '@mantine/core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AudienceStep } from '../AudienceStep';
import { useXrpcAgentStore } from '@/state/XrpcAgent';
import type { PostComposerState } from '@/types/postComposer';

vi.mock('@/components/OwnedListPicker', () => ({
  OwnedListPicker: ({ onChange }: { onChange: (v: { uri: string; name: string }) => void }) => (
    <button type="button" onClick={() => onChange({ uri: 'at://did:plc:alice/app.bsky.graph.list/1', name: 'My List' })}>
      Select List
    </button>
  ),
}));

vi.mock('@/components/ReplyList', () => ({
  ReplyList: () => <div data-testid="reply-list" />,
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
  useXrpcAgentStore.setState({ did: '', agent: undefined });
  vi.restoreAllMocks();
});

function makeState(overrides: Partial<PostComposerState> = {}): PostComposerState {
  return {
    mode: 'create',
    step: 'audience',
    text: 'hello [world]',
    textForRecord: 'hello ○○○○○',
    textForBluesky: 'hello ○○○○○',
    blurredText: 'hello ○○○○○',
    additional: '',
    simpleMode: false,
    limitConsecutive: false,
    visibility: 'public',
    password: '',
    threadGate: [],
    postGate: { allowQuote: true },
    dirty: false,
    submitting: false,
    ...overrides,
  };
}

describe('AudienceStep component', () => {
  it('switches visibility options, handles password spaces & list selection, and toggles gates', () => {
    useXrpcAgentStore.setState({ did: 'did:plc:alice' });
    const setState = vi.fn();

    const { rerender } = render(
      <MantineProvider>
        <AudienceStep state={makeState({ visibility: 'password', password: 'has space' })} setState={setState} defaultDetailsOpened />
      </MantineProvider>,
    );

    const pwInput = screen.getByPlaceholderText('p@ssw0rd');
    fireEvent.change(pwInput, { target: { value: 'next-pw' } });
    expect(setState).toHaveBeenCalledWith({ password: 'next-pw' });

    const switches = screen.getAllByRole('switch');
    fireEvent.click(switches[0]!);
    expect(setState).toHaveBeenCalledWith({ postGate: { allowQuote: false } });

    fireEvent.click(switches[1]!);
    expect(screen.getByTestId('reply-list')).toBeInTheDocument();

    rerender(
      <MantineProvider>
        <AudienceStep state={makeState({ visibility: 'list' })} setState={setState} />
      </MantineProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Select List' }));
    expect(setState).toHaveBeenCalledWith({ listUri: 'at://did:plc:alice/app.bsky.graph.list/1' });
  });
});
