// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { MantineProvider } from "@mantine/core";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { PasswordUnlockGate } from "../PasswordUnlockGate";

vi.mock("@/state/Locale", () => ({
  useLocale: () => ({
    localeData: {
      DeleteList_DecryptButton: "Unlock",
      DeleteList_DecryptErrorMessage: "Wrong password.",
      DeleteList_DecryptRequired: "Password is required.",
      PostComposer_PasswordUnlockDataMissing: "Password data is missing.",
      PostComposer_PasswordUnlockDescription: "Enter the password to edit this post.",
      PostComposer_PasswordUnlockTitle: "Edit password post",
      DeleteList_EncryptedFetchFailed: "Could not retrieve the post.",
    },
  }),
}));

beforeAll(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
});

function renderPasswordUnlockGate(onUnlocked = vi.fn()) {
  render(
    <MantineProvider>
      <PasswordUnlockGate did="did:plc:abc" encryptCid="bafy-encrypt" onUnlocked={onUnlocked} />
    </MantineProvider>,
  );
  return { onUnlocked };
}

describe("PasswordUnlockGate", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it.each([
    [403, "Wrong password."],
    [502, "Could not retrieve the post."],
  ] as const)("distinguishes unlock errors for HTTP %i", async (status, message) => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: false,
      status,
    } as Response);

    renderPasswordUnlockGate();
    await userEvent.type(screen.getByPlaceholderText("p@ssw0rd"), "bad-pass");
    await userEvent.click(screen.getByRole("button", { name: "Unlock" }));

    expect(await screen.findByText(message)).toBeVisible();
  });

  it("calls onUnlocked after successful decrypt without persisting an edit unlock draft", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        text: "Decrypted text",
        additional: "Decrypted additional",
      }),
    } as Response);
    const { onUnlocked } = renderPasswordUnlockGate();

    await userEvent.type(screen.getByPlaceholderText("p@ssw0rd"), "p@ssword");
    await userEvent.click(screen.getByRole("button", { name: "Unlock" }));

    expect(await screen.findByRole("button", { name: "Unlock" })).toBeEnabled();
    expect(globalThis.fetch).toHaveBeenCalledWith("/xrpc/uk.skyblur.post.decryptByCid", expect.objectContaining({
      body: JSON.stringify({
        repo: "did:plc:abc",
        cid: "bafy-encrypt",
        password: "p@ssword",
      }),
    }));
    expect(onUnlocked).toHaveBeenCalledWith({
      text: "Decrypted text",
      additional: "Decrypted additional",
      password: "p@ssword",
      encryptKey: "p@ssword",
    });
  });
});
