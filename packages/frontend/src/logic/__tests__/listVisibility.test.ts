import type { Client } from '@atcute/client';
import { describe, expect, it, vi } from 'vitest';
import {
  compactListUri,
  fallbackListName,
  fetchListSummary,
  fetchOwnedLists,
  isListVisibility,
  isRestrictedVisibility,
  normalizeListView,
} from '../listVisibility';
import { VISIBILITY_FOLLOWERS, VISIBILITY_LIST, VISIBILITY_PUBLIC } from '@/types/types';

describe('listVisibility', () => {
  it('detects visibility predicates and formats list URIs and names', () => {
    expect(isListVisibility(VISIBILITY_LIST)).toBe(true);
    expect(isListVisibility(VISIBILITY_PUBLIC)).toBe(false);
    expect(isRestrictedVisibility(VISIBILITY_FOLLOWERS)).toBe(true);
    expect(isRestrictedVisibility(VISIBILITY_PUBLIC)).toBe(false);
    expect(isRestrictedVisibility(null)).toBe(false);

    expect(fallbackListName('at://did:plc:alice/app.bsky.graph.list/rkey1')).toBe('rkey1');
    expect(fallbackListName('at://did:plc:alice/')).toBe('did:plc:alice/');
    expect(compactListUri('at://short')).toBe('at://short');
    expect(compactListUri('at://did:plc:very-long-did-identifier/app.bsky.graph.list/3abcxyz123456')).toBe(
      'at://did:plc:very-long-d...cxyz123456',
    );
  });

  it('normalizes list views and ignores missing URIs', () => {
    expect(normalizeListView(null)).toBeNull();
    expect(normalizeListView({})).toBeNull();
    expect(
      normalizeListView({
        uri: 'at://did:plc:alice/app.bsky.graph.list/mylist',
        cid: 'bafy1',
        description: 'desc',
        purpose: 'app.bsky.graph.defs#curatelist',
        avatar: 'https://cdn.example/a.png',
        listItemCount: 3,
      }),
    ).toEqual({
      uri: 'at://did:plc:alice/app.bsky.graph.list/mylist',
      cid: 'bafy1',
      name: 'mylist',
      description: 'desc',
      purpose: 'app.bsky.graph.defs#curatelist',
      avatar: 'https://cdn.example/a.png',
      memberCount: 3,
    });
  });

  it('fetches paginated owned lists and list summaries cleanly', async () => {
    const get = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        data: {
          cursor: 'c2',
          lists: [
            { uri: 'at://did:plc:other/list/1', name: 'Other', creator: { did: 'did:plc:other' } },
            { uri: 'at://did:plc:alice/list/1', name: 'Mine 1', creator: { did: 'did:plc:alice' } },
          ],
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        data: {
          lists: [{ uri: 'at://did:plc:alice/list/2', name: 'Mine 2', creator: { did: 'did:plc:alice' } }],
        },
      })
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({
        ok: true,
        data: { list: { uri: 'at://did:plc:alice/list/1', name: 'Mine 1' } },
      })
      .mockResolvedValueOnce({ ok: false });

    const agent = { get } as unknown as Client;
    await expect(fetchOwnedLists(agent, 'did:plc:alice')).resolves.toEqual([
      expect.objectContaining({ uri: 'at://did:plc:alice/list/1', name: 'Mine 1' }),
      expect.objectContaining({ uri: 'at://did:plc:alice/list/2', name: 'Mine 2' }),
    ]);

    await expect(fetchOwnedLists(agent, 'did:plc:alice')).rejects.toThrow('Failed to fetch lists');

    await expect(fetchListSummary(agent, 'at://did:plc:alice/list/1')).resolves.toEqual(
      expect.objectContaining({ uri: 'at://did:plc:alice/list/1', name: 'Mine 1' }),
    );
    await expect(fetchListSummary(agent, 'at://did:plc:alice/list/1')).resolves.toBeNull();
  });
});
