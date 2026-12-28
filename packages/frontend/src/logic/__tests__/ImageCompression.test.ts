import { afterEach, describe, expect, it, vi } from "vitest";
import { compressImage } from "../ImageCompression";

describe("compressImage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("rejects with an Error when image loading fails with a non-Error event", async () => {
    const createObjectURL = vi.fn(() => "blob:mock-image");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });
    vi.stubGlobal(
      "Image",
      class MockImage {
        onerror: ((event: unknown) => void) | null = null;
        set src(_value: string) {
          queueMicrotask(() => {
            this.onerror?.({ type: "error" });
          });
        }
      },
    );

    const largeFile = new File([new Uint8Array(1024 * 1024)], "photo.png", {
      type: "image/png",
    });

    await expect(compressImage(largeFile, 100)).rejects.toThrow(
      "Failed to load image for compression.",
    );
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-image");
  });
});
