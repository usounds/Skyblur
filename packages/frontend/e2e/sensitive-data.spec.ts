import { expect, test } from "./fixtures";
import { mockDid, useLoggedInOAuthMock } from "./oauth-mock";

const secondDid = "did:plc:viewer-b";

async function switchViewer(page: import("@playwright/test").Page, did: string) {
  await page.evaluate((nextDid) => {
    (window as unknown as { __skyblurUseXrpcAgentStore: typeof import("../src/state/XrpcAgent").useXrpcAgentStore }).__skyblurUseXrpcAgentStore.setState({ did: nextDid, isSessionChecked: true });
  }, did);
}

for (const variant of ["restricted", "password"] as const) {
  test(`${variant} plaintext is cleared on account switch and logout`, async ({ page, context, baseURL }) => {
    await useLoggedInOAuthMock(page, context, baseURL, { postVariant: variant });
    await page.goto(`/profile/${encodeURIComponent(mockDid)}`);
    const secret = variant === "restricted" ? "Fetched restricted E2E text" : "Decrypted E2E password text";
    if (variant === "restricted") {
      await page.getByText("*****", { exact: true }).click();
    } else {
      const input = page.locator("main input");
      await expect(input).toHaveAttribute("type", "password");
      await input.fill("synthetic-password");
      await page.getByRole("button", { name: "Unlock", exact: true }).click();
    }
    await expect(page.getByText(secret, { exact: true })).toBeVisible();
    await switchViewer(page, secondDid);
    await expect(page.getByText(secret, { exact: true })).toHaveCount(0);
    // Unlock again as the new viewer, then verify logout erases this new plaintext too.
    if (variant === "restricted") await page.getByText("*****", { exact: true }).click();
    else {
      await page.locator("main input").fill("synthetic-password");
      await page.getByRole("button", { name: "Unlock", exact: true }).click();
    }
    await expect(page.getByText(secret, { exact: true })).toBeVisible();
    await page.evaluate(() => (window as unknown as { __skyblurUseXrpcAgentStore: typeof import("../src/state/XrpcAgent").useXrpcAgentStore }).__skyblurUseXrpcAgentStore.getState().logout("soft"));
    await expect(page.getByText(secret, { exact: true })).toHaveCount(0);
    await switchViewer(page, secondDid);
    await expect(page.getByText(secret, { exact: true })).toHaveCount(0);
  });

  test(`${variant} delayed unlock cannot populate the next account`, async ({ page, context, baseURL }) => {
    await useLoggedInOAuthMock(page, context, baseURL, { postVariant: variant });
    const method = variant === "restricted" ? "getPost" : "decryptByCid";
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    let started!: () => void;
    const requested = new Promise<void>((resolve) => { started = resolve; });
    await page.route(`**/xrpc/uk.skyblur.post.${method}`, async (route) => {
      started();
      await pending;
      await route.fulfill({ json: { text: "DELAYED_PRIVATE_BODY", additional: "DELAYED_PRIVATE_NOTE" } });
    });
    await page.goto(`/profile/${encodeURIComponent(mockDid)}`);
    if (variant === "restricted") await page.getByText("*****", { exact: true }).click();
    else {
      await page.locator("main input").fill("synthetic-password");
      await page.getByRole("button", { name: "Unlock", exact: true }).click();
    }
    await requested;
    await switchViewer(page, secondDid);
    const completed = page.waitForResponse((response) => response.url().endsWith(`uk.skyblur.post.${method}`));
    release();
    await completed;
    await expect(page.locator("main")).not.toContainText("DELAYED_PRIVATE_BODY");
    await expect(page.locator("main")).not.toContainText("DELAYED_PRIVATE_NOTE");
  });
}

for (const [owner, sensitiveOwner] of [[undefined, undefined], ["did:plc:previous-account", "did:plc:previous-account"], [mockDid, mockDid], [mockDid, "did:plc:previous-account"]]) {
  test(`password draft restoration requires matching ownership: ${owner ?? "unknown"}/${sensitiveOwner ?? "unknown"}`, async ({ page, context, baseURL }) => {
    await useLoggedInOAuthMock(page, context, baseURL);
    await context.addInitScript(({ owner, sensitiveOwner }) => {
      localStorage.setItem("zustand.temptext", JSON.stringify({ version: 0, state: {
        text: "", additional: "", visibility: "password", ownerDid: owner, simpleMode: false, reply: "",
      } }));
      localStorage.setItem("zustand.sensitive-post-draft", JSON.stringify({ version: 0, state: {
        text: "ACCOUNT_A_PRIVATE_DRAFT", additional: "PRIVATE_NOTE", password: "PRIVATE_PASSWORD", ownerDid: sensitiveOwner,
      } }));
    }, { owner, sensitiveOwner });
    await page.goto("/console/posts/new");
    if (owner === mockDid && sensitiveOwner === mockDid) {
      await expect(page.getByText("ACCOUNT_A_PRIVATE_DRAFT", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Restore", exact: true }).click();
      await expect(page.locator("textarea:visible").first()).toHaveValue("ACCOUNT_A_PRIVATE_DRAFT");
    } else {
      await expect(page.locator("textarea:visible").first()).toHaveValue("");
      await expect(page.locator("body")).not.toContainText("ACCOUNT_A_PRIVATE_DRAFT");
      const stored = await page.evaluate(() => localStorage.getItem("zustand.sensitive-post-draft"));
      expect(stored).not.toContain("ACCOUNT_A_PRIVATE_DRAFT");
      expect(stored).not.toContain("PRIVATE_PASSWORD");
    }
  });
}

test("mounted composer resets before another account can edit or persist its draft", async ({ page, context, baseURL }) => {
  test.info().annotations.push({ type: "session-request-budget", description: "2" });
  await useLoggedInOAuthMock(page, context, baseURL);
  await page.goto("/console/posts/new");
  const editor = page.locator("textarea:visible").first();
  await editor.fill("ACCOUNT_A_PRIVATE_DRAFT");
  await page.route("**/api/oauth/session", (route) => route.fulfill({ json: {
    authenticated: true, did: secondDid, pds: "https://pds.example.com", scope: "atproto",
  } }));
  await page.evaluate(async () => {
    const store = (window as unknown as { __skyblurUseXrpcAgentStore: typeof import("../src/state/XrpcAgent").useXrpcAgentStore }).__skyblurUseXrpcAgentStore;
    store.getState().setIsSessionChecked(false);
    await store.getState().checkSession();
  });
  await expect(editor).toHaveValue("");
  await editor.fill("ACCOUNT_B_DRAFT");
  const persisted = await page.evaluate(() => JSON.parse(localStorage.getItem("zustand.temptext")!).state);
  expect(persisted.ownerDid).toBe(secondDid);
  expect(persisted.text).toBe("ACCOUNT_B_DRAFT");
});


test("explicit drafts update in place after reopening and recovery", async ({ page, context, baseURL }) => {
  await useLoggedInOAuthMock(page, context, baseURL);
  const editor = page.locator("textarea:visible").first();
  const save = page.getByRole("button", { name: "Save draft", exact: true });
  for (const body of ["Draft A", "Draft B"]) {
    await page.goto("/console/posts/new");
    await editor.fill(body);
    await expect(page.getByRole("button", { name: /^Drafts/ })).toHaveCount(0);
    await save.click();
    await expect(page).toHaveURL(/\/console$/);
  }
  await page.goto("/console");
  await page.getByRole("button", { name: "Drafts (2)", exact: true }).click();
  await page.getByRole("button", { name: /^Draft A/ }).click();
  await expect(editor).toHaveValue("Draft A");
  await editor.fill("Draft A updated");
  await page.reload();
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(editor).toHaveValue("Draft A updated");
  await save.click();
  await expect(page).toHaveURL(/\/console$/);
  await page.goto("/console/posts/new");
  await expect(editor).toHaveValue("");
  await page.goto("/console");
  await page.getByRole("button", { name: "Drafts (2)", exact: true }).click();
  const remove = page.getByRole("button", { name: "Delete Draft A updated" });
  await remove.click();
  const confirm = page.getByRole("dialog", { name: "Delete selected drafts?" });
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await remove.click();
  await confirm.getByRole("button", { name: "Delete" }).click();
  await expect(remove).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Bulk delete" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Draft B/ })).toBeVisible();
});


test("discarding edits keeps the saved draft and posting removes it", async ({ page, context, baseURL }) => {
  await useLoggedInOAuthMock(page, context, baseURL);
  await page.goto("/console/posts/new");
  const editor = page.locator("textarea:visible").first();
  await editor.fill("Saved draft [secret]");
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page).toHaveURL(/\/console$/);
  await page.goto("/console");
  await page.getByRole("button", { name: "Drafts (1)", exact: true }).click();
  await page.getByRole("button", { name: /^Saved draft/ }).click();
  await editor.fill("Unsaved change");
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.getByRole("button", { name: "Discard changes", exact: true }).click();
  await expect(page).toHaveURL(/\/console$/);
  await page.goto("/console/posts/new");
  await expect(editor).toHaveValue("");
  await page.goto("/console");
  await page.getByRole("button", { name: "Drafts (1)", exact: true }).click();
  await page.getByRole("button", { name: /^Saved draft/ }).click();
  await expect(editor).toHaveValue("Saved draft [secret]");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Post", exact: true }).click();
  await page.getByRole("button", { name: "Back to console", exact: true }).click();
  await expect(page).toHaveURL(/\/console$/);
  await page.goto("/console");
  await expect(page.getByRole("button", { name: "Drafts (0)", exact: true })).toBeVisible();
  const count = await page.evaluate(() => new Promise<number>((resolve, reject) => {
    const open = indexedDB.open("skyblur-post-drafts", 1);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const request = db.transaction("drafts").objectStore("drafts").count();
      request.onsuccess = () => { db.close(); resolve(request.result); };
      request.onerror = () => { db.close(); reject(request.error); };
    };
  }));
  expect(count).toBe(0);
});


test("saved drafts are scoped to the account and can be deleted together", async ({ page, context, baseURL }) => {
  await useLoggedInOAuthMock(page, context, baseURL);
  for (const body of ["Private draft A", "Private draft B"]) {
    await page.goto("/console/posts/new");
    await page.locator("textarea:visible").first().fill(body);
    await page.getByRole("button", { name: "Save draft", exact: true }).click();
    await expect(page).toHaveURL(/\/console$/);
  }
  await page.goto("/console");
  await expect(page.getByRole("button", { name: "Drafts (2)", exact: true })).toBeVisible();
  await switchViewer(page, secondDid);
  await page.getByRole("button", { name: "Drafts (0)", exact: true }).click();
  await expect(page.getByText("No drafts", { exact: true })).toBeVisible();
  await expect(page.getByText("Private draft A", { exact: true })).toHaveCount(0);
  await switchViewer(page, mockDid);
  await page.getByRole("button", { name: "Drafts (2)", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const bulk = dialog.getByRole("button", { name: "Bulk delete", exact: true });
  await bulk.waitFor();
  // Mantine's fade-down transition starts 30px above the final position.
  // WebKit can report no animations before the first transition frame.
  await expect(dialog).toHaveCSS("opacity", "1");
  await expect(dialog).toHaveCSS("transform", /^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
  const row = dialog.getByRole("button", { name: /^Private draft A/ });
  const bounds = await dialog.boundingBox();
  const rowBounds = await row.boundingBox();
  await bulk.click();
  const boxes = dialog.getByRole("checkbox");
  await expect(boxes).toHaveCount(2);
  await expect.poll(() => dialog.boundingBox()).toEqual(bounds);
  expect(await row.boundingBox()).toEqual(rowBounds);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(await dialog.boundingBox()).toEqual(bounds);
  await bulk.click();
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("dialog", { name: "Delete selected drafts?" }).getByRole("button", { name: "Delete" }).click();
  await expect(dialog.getByText("No drafts", { exact: true })).toBeVisible();
});

test("saving a draft keeps composer controls visually stable until navigation", async ({ page, context, baseURL }) => {
  await useLoggedInOAuthMock(page, context, baseURL);
  await page.goto("/console/posts/new");
  await page.locator("textarea:visible").first().fill("Stable save");
  const save = page.getByRole("button", { name: "Save draft", exact: true });
  await save.evaluate(button => {
    const observer = new MutationObserver(records => {
      if (records.some(record => record.target === button || (record.target as Element).matches("fieldset"))) {
        sessionStorage.setItem("composer-disabled", "true");
      }
    });
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["disabled"] });
  });
  await save.click();
  await expect(page).toHaveURL(/\/console$/);
  expect(await page.evaluate(() => sessionStorage.getItem("composer-disabled"))).toBeNull();
});

test("composer textarea auto-resizes up to 400px with native scrolling and wraps selected brackets", async ({
  page,
  context,
  baseURL,
}) => {
  await useLoggedInOAuthMock(page, context, baseURL);
  await page.goto("/console/posts/new");

  const editor = page.locator("textarea:visible").first();
  await expect(editor).toBeVisible();
  await expect(page.locator('[class*="scrollThumb"], [class*="scrollTrack"]')).toHaveCount(0);

  await editor.fill("hello world");
  await expect(page.getByText("11/300", { exact: true })).toBeVisible();
  await editor.evaluate((element: HTMLTextAreaElement) => {
    element.focus();
    element.setSelectionRange(6, 11);
  });
  await page.getByRole("button", { name: "Enclose the selected text with []", exact: true }).click();
  await expect(editor).toHaveValue("hello [world]");

  await editor.fill("line 1\nline 2\nline 3");
  const compactMetrics = await editor.evaluate((element: HTMLTextAreaElement) => {
    const style = window.getComputedStyle(element);
    return {
      height: parseFloat(style.height),
      overflowY: style.overflowY,
    };
  });
  expect(compactMetrics.height).toBeLessThan(400);
  expect(compactMetrics.overflowY).toBe("hidden");

  const longLines = Array.from({ length: 40 }, (_, index) => `L${index}`).join("\n");
  await editor.fill(longLines);
  await expect(editor).toHaveValue(longLines);

  const overflowMetrics = await editor.evaluate((element: HTMLTextAreaElement) => {
    const style = window.getComputedStyle(element);
    element.scrollTop = 120;
    return {
      height: parseFloat(style.height),
      overflowY: style.overflowY,
      scrollHeight: element.scrollHeight,
      clientHeight: element.clientHeight,
      scrollTop: element.scrollTop,
    };
  });
  expect(overflowMetrics.height).toBe(400);
  expect(overflowMetrics.overflowY).toBe("auto");
  expect(overflowMetrics.scrollHeight).toBeGreaterThan(overflowMetrics.clientHeight);
  expect(overflowMetrics.scrollTop).toBeGreaterThan(0);
});
