// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { MantineProvider, Modal } from "@mantine/core";
import { Notifications } from "@mantine/notifications";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthenticationTitle } from "../login/Login";
import { AtPassport } from "@atpassport/client";

const passportMocks = vi.hoisted(() => ({
  isHandleAssistSupported: vi.fn(() => true),
  requestHandleAssist: vi.fn(),
  setAtpstateCookie: vi.fn(),
  generateAuthUrl: vi.fn(() => ({ url: "https://preview.atpassport.net/ja/authentication?test=1", atpstate: "mock-state" })),
}));

vi.mock("@atpassport/client", () => {
  class MockAtPassport {
    isHandleAssistSupported = passportMocks.isHandleAssistSupported;
    requestHandleAssist = passportMocks.requestHandleAssist;
    generateAuthUrl = passportMocks.generateAuthUrl;
  }

  return {
    AtPassport: vi.fn(MockAtPassport),
    setAtpstateCookie: passportMocks.setAtpstateCookie,
    AtPassportUI: {
      en: { title: "Login with @passport", description: "Handle input assist" },
      ja: { title: "@passportでログイン", description: "ハンドル入力アシスト" },
    },
  };
});

beforeAll(() => {
  class MockResizeObserver {
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
  }
  global.ResizeObserver = MockResizeObserver as any;

  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: () => ({
      matches: false,
      media: "",
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  });
});

describe("AuthenticationTitle with FedCM support", () => {
  const originalLocation = window.location;

  beforeEach(() => {
    passportMocks.isHandleAssistSupported.mockReturnValue(true);
    passportMocks.requestHandleAssist.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    localStorage.clear();
  });

  function renderLogin(isModal = false) {
    return render(
      <MantineProvider>
        <Notifications />
        <AuthenticationTitle isModal={isModal} />
      </MantineProvider>,
    );
  }

  it("handles FedCM success by filling handle and proceeding with sign-in", async () => {
    const user = userEvent.setup();
    const assignMock = vi.fn();

    delete (window as any).location;
    window.location = {
      ...originalLocation,
      origin: "https://skyblur.uk",
      hostname: "skyblur.uk",
      search: "",
      assign: assignMock,
    } as any;

    passportMocks.requestHandleAssist.mockImplementation(async () => {
      return {
        did: "did:plc:test12345",
        username: "alice.bsky.social",
        token: "mock-token",
      };
    });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ url: "https://auth.bsky.social/oauth/authorize?test=1" }),
    });
    globalThis.fetch = fetchMock;

    renderLogin();

    const agreeCheckbox = screen.getByRole("checkbox");
    await user.click(agreeCheckbox);

    const atPassportBtn = await screen.findByRole("button", { name: /@passport/i });
    await user.click(atPassportBtn);

    await waitFor(() => {
      expect(passportMocks.requestHandleAssist).toHaveBeenCalledTimes(1);
    });

    expect(AtPassport).toHaveBeenCalledWith(expect.objectContaining({
      callbackUrl: "https://skyblur.uk/api/oauth/atpassport",
      requiredParams: ["redirect_uri"],
      fedcm: true,
    }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/api/oauth/login?handle=alice.bsky.social"),
        expect.any(Object),
      );
      expect(assignMock).toHaveBeenCalledWith("https://auth.bsky.social/oauth/authorize?test=1");
    });
  });

  it("uses the dev Skyblur callback for @passport", async () => {
    const user = userEvent.setup();

    delete (window as any).location;
    window.location = {
      ...originalLocation,
      origin: "https://dev.skyblur.uk",
      hostname: "dev.skyblur.uk",
      search: "",
      assign: vi.fn(),
    } as any;

    passportMocks.requestHandleAssist.mockResolvedValue(null);

    renderLogin();

    await user.click(screen.getByRole("checkbox"));
    await user.click(await screen.findByRole("button", { name: /@passport/i }));

    await waitFor(() => {
      expect(AtPassport).toHaveBeenCalledWith(expect.objectContaining({
        callbackUrl: "https://dev.skyblur.uk/api/oauth/atpassport",
        requiredParams: ["redirect_uri"],
        fedcm: true,
      }));
      expect(passportMocks.requestHandleAssist).toHaveBeenCalledOnce();
    });
  });

  it("renders the unified @passport button and executes fallback redirect when FedCM triggers fallback", async () => {
    const user = userEvent.setup();
    const assignMock = vi.fn();

    delete (window as any).location;
    window.location = {
      ...originalLocation,
      origin: "https://skyblur.uk",
      hostname: "skyblur.uk",
      search: "",
      assign: assignMock,
    } as any;

    passportMocks.requestHandleAssist.mockImplementation(async (options: any) => {
      if (options?.fallback) {
        return await options.fallback();
      }
      return null;
    });

    renderLogin();

    expect(screen.getByRole("button", { name: /@passport/i })).toBeInTheDocument();
    expect(screen.getByText("ハンドル入力アシスト")).toBeInTheDocument();

    const agreeCheckbox = screen.getByRole("checkbox");
    await user.click(agreeCheckbox);

    const atPassportBtn = screen.getByRole("button", { name: /@passport/i });
    await user.click(atPassportBtn);

    await waitFor(() => {
      expect(passportMocks.requestHandleAssist).toHaveBeenCalledTimes(1);
      expect(passportMocks.setAtpstateCookie).toHaveBeenCalledWith("mock-state", undefined);
      expect(passportMocks.generateAuthUrl).toHaveBeenCalledWith(expect.objectContaining({
        redirect_uri: expect.stringContaining("/console"),
      }));
      expect(assignMock).toHaveBeenCalledWith(
        expect.stringContaining("https://preview.atpassport.net/ja/authentication"),
      );
    });
  });

  it("resets loading and leaves form intact when FedCM is dismissed by user", async () => {
    const user = userEvent.setup();
    const assignMock = vi.fn();

    delete (window as any).location;
    window.location = {
      ...originalLocation,
      origin: "https://skyblur.uk",
      hostname: "skyblur.uk",
      search: "",
      assign: assignMock,
    } as any;

    passportMocks.requestHandleAssist.mockResolvedValue(null);

    renderLogin();

    const agreeCheckbox = screen.getByRole("checkbox");
    await user.click(agreeCheckbox);

    const atPassportBtn = await screen.findByRole("button", { name: /@passport/i });
    await user.click(atPassportBtn);

    await waitFor(() => {
      expect(atPassportBtn).not.toBeDisabled();
    });

    expect(assignMock).not.toHaveBeenCalled();
  });

  it("does not redirect when FedCM fails at runtime", async () => {
    const user = userEvent.setup();
    const assignMock = vi.fn();

    delete (window as any).location;
    window.location = {
      ...originalLocation,
      origin: "https://skyblur.uk",
      hostname: "skyblur.uk",
      search: "",
      assign: assignMock,
    } as any;

    passportMocks.requestHandleAssist.mockResolvedValue(null);

    renderLogin();

    const agreeCheckbox = screen.getByRole("checkbox");
    await user.click(agreeCheckbox);

    const atPassportBtn = await screen.findByRole("button", { name: /@passport/i });
    await user.click(atPassportBtn);

    await waitFor(() => {
      expect(passportMocks.requestHandleAssist).toHaveBeenCalledOnce();
    });
    expect(assignMock).not.toHaveBeenCalled();
  });

  it("disables the handle input while login is processing", async () => {
    const user = userEvent.setup();
    let resolveFetch: (value: any) => void;
    const fetchPromise = new Promise((resolve) => {
      resolveFetch = resolve;
    });

    globalThis.fetch = vi.fn().mockReturnValue(fetchPromise);

    renderLogin();

    const agreeCheckbox = screen.getByRole("checkbox");
    await user.click(agreeCheckbox);

    const handleInput = screen.getByRole("combobox");
    expect(handleInput).not.toBeDisabled();

    await user.type(handleInput, "alice.bsky.social");
    const loginButton = screen.getByRole("button", { name: /^ログイン$|^Login$/i });
    await user.click(loginButton);

    await waitFor(() => {
      expect(handleInput).toBeDisabled();
    });

    resolveFetch!({
      ok: true,
      json: async () => ({ url: "https://auth.bsky.social/oauth/authorize?test=1" }),
    });
  });

  it("closes a host Modal on Escape even after desktop auto-focus runs with empty suggestions", async () => {
    const user = userEvent.setup();

    function ModalHost() {
      const [opened, setOpened] = useState(true);
      return (
        <MantineProvider>
          <Notifications />
          <Modal opened={opened} onClose={() => setOpened(false)} title="Login">
            <AuthenticationTitle isModal={true} />
          </Modal>
        </MantineProvider>
      );
    }

    render(<ModalHost />);

    const dialog = screen.getByRole("dialog", { name: "Login" });
    const handleInput = screen.getByRole("combobox");

    await waitFor(() => {
      expect(handleInput).toHaveFocus();
    }, { timeout: 1000 });

    expect(handleInput).not.toHaveAttribute("data-mantine-stop-propagation", "true");

    await user.keyboard("{Escape}");

    await waitFor(() => {
      expect(dialog).not.toBeInTheDocument();
    });
  });

  it("displays loginError params and validates malformed handles before sign-in", async () => {
    const user = userEvent.setup();
    const origLocation = window.location;
    const mockLocation = {
      ...origLocation,
      origin: "https://skyblur.uk",
      hostname: "skyblur.uk",
      search: "?loginError=invalid_handle",
      assign: vi.fn(),
    };
    Object.defineProperty(window, "location", { configurable: true, value: mockLocation });

    try {
      const { rerender } = renderLogin();
      expect(screen.getByText(/無効なハンドル|Invalid/i)).toBeInTheDocument();

      mockLocation.search = "?loginError=rejected";
      rerender(
        <MantineProvider>
          <Notifications />
          <AuthenticationTitle isModal={false} />
        </MantineProvider>,
      );

      await user.click(screen.getByRole("checkbox"));
      const input = screen.getByRole("combobox");
      const loginButton = screen.getByRole("button", { name: /^ログイン$|^Login$/i });

      for (const bad of ["has space", "under_score", "@leading", "trailing.", "two..dots", "bad!char", "nodot", "alice.bsky.socal"]) {
        await user.clear(input);
        await user.type(input, bad);
        await user.click(loginButton);
      }
      expect(screen.getAllByRole("alert").length).toBeGreaterThan(0);
    } finally {
      Object.defineProperty(window, "location", { configurable: true, value: origLocation });
    }
  });
});
