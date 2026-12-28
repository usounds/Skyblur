import { toRejectionError } from "@skyblur/shared/runtime";
import type { PostComposerInitialData, PostComposerState } from "@/types/postComposer";
import { transformPostText } from "@/logic/postComposer/text";
import { fromReplyPostSnapshot, toReplyPostSnapshot } from "./TempPost";

export type PostDraft = {
  id: string;
  ownerDid: string;
  updatedAt: number;
  data: PostComposerInitialData;
};

export function draftPreview(data: PostComposerInitialData | null, omitChar: string) {
  const result = transformPostText({
    text: data?.text ?? "",
    simpleMode: !!data?.simpleMode,
    limitConsecutive: !!data?.limitConsecutive,
    omitChar,
  });
  return result.validationError ? omitChar.repeat(5) : result.blurredText;
}

export function draftData(state: PostComposerState, authorDid: string): PostComposerInitialData {
  return {
    mode: "create", authorDid,
    text: state.text, additional: state.additional,
    simpleMode: state.simpleMode, limitConsecutive: state.limitConsecutive,
    visibility: state.visibility, listUri: state.listUri,
    replyPost: fromReplyPostSnapshot(toReplyPostSnapshot(state.replyPost)),
    threadGate: state.threadGate, postGate: state.postGate,
  };
}

async function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("skyblur-post-drafts", 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore("drafts", { keyPath: ["ownerDid", "id"] });
      store.createIndex("ownerDid", "ownerDid");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(toRejectionError(request.error, "Failed to open post drafts database."));
  });
}

async function transaction<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction("drafts", mode);
      const request = operation(tx.objectStore("drafts"));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(toRejectionError(tx.error, "Post drafts transaction aborted."));
      tx.onerror = () => reject(toRejectionError(tx.error, "Post drafts transaction failed."));
    });
  } finally {
    db.close();
  }
}

export async function listPostDrafts(ownerDid: string): Promise<PostDraft[]> {
  const drafts = await transaction("readonly", store => store.index("ownerDid").getAll(ownerDid)) as PostDraft[];
  return drafts.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getPostDraft(ownerDid: string, id: string): Promise<PostDraft | undefined> {
  return transaction("readonly", store => store.get([ownerDid, id]));
}

export async function savePostDraft(id: string, ownerDid: string, state: PostComposerState) {
  await transaction("readwrite", store => store.put({
    id, ownerDid, updatedAt: Date.now(), data: draftData(state, ownerDid),
  } satisfies PostDraft));
}

export async function deletePostDraft(ownerDid: string, id: string) {
  await transaction("readwrite", store => store.delete([ownerDid, id]));
}
