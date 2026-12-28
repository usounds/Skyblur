import { afterEach, describe, expect, it, vi } from "vitest";
import { getPostDraft, listPostDrafts } from "../PostDrafts";

type FakeRequest = {
  result: unknown;
  error: DOMException | null;
  onupgradeneeded?: () => void;
  onsuccess?: () => void;
  onerror?: () => void;
};

describe("PostDrafts IndexedDB error normalization", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("rejects with an Error when indexedDB.open fails with null request.error", async () => {
    vi.stubGlobal("indexedDB", {
      open: () => {
        const request: FakeRequest = { result: null, error: null };
        queueMicrotask(() => request.onerror?.());
        return request;
      },
    });

    await expect(listPostDrafts("did:plc:alice")).rejects.toThrow(
      "Failed to open post drafts database.",
    );
  });

  it("rejects with an Error on transaction abort and error", async () => {
    const txHandlers: {
      oncomplete?: () => void;
      onabort?: () => void;
      onerror?: () => void;
      error: DOMException | null;
    } = { error: null };

    let trigger: "abort" | "error" = "abort";
    const close = vi.fn();

    vi.stubGlobal("indexedDB", {
      open: () => {
        const db = {
          close,
          transaction: () => ({
            objectStore: () => ({
              get: () => ({}),
            }),
            set oncomplete(fn: (() => void) | undefined) {
              txHandlers.oncomplete = fn;
            },
            set onabort(fn: (() => void) | undefined) {
              txHandlers.onabort = fn;
            },
            set onerror(fn: (() => void) | undefined) {
              txHandlers.onerror = fn;
              if (fn) {
                queueMicrotask(() => {
                  if (trigger === "abort") txHandlers.onabort?.();
                  else txHandlers.onerror?.();
                });
              }
            },
            get error() {
              return txHandlers.error;
            },
          }),
        };
        const request: FakeRequest = { result: db, error: null };
        queueMicrotask(() => request.onsuccess?.());
        return request;
      },
    });

    await expect(getPostDraft("did:plc:alice", "draft-1")).rejects.toThrow(
      "Post drafts transaction aborted.",
    );

    trigger = "error";
    await expect(getPostDraft("did:plc:alice", "draft-1")).rejects.toThrow(
      "Post drafts transaction failed.",
    );
    expect(close).toHaveBeenCalledTimes(2);
  });
});
