import { afterEach, describe, expect, it, vi } from "vitest";
import { compressImage } from "../ImageCompression";

describe("compressImage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("returns original file without reading image when already within maxSizeInfo", async () => {
    const smallFile = new File([new Uint8Array(64)], "small.png", { type: "image/png" });
    await expect(compressImage(smallFile, 128)).resolves.toBe(smallFile);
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

  it("handles missing 2d context, null blob, and iterative quality reduction", async () => {
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { createObjectURL: vi.fn(() => "blob:img"), revokeObjectURL });

    let mode: "no-ctx" | "null-blob" | "shrink" = "no-ctx";
    const drawImage = vi.fn();
    const toBlob = vi.fn((cb: (blob: Blob | null) => void, _type: string, q: number) => {
      if (mode === "null-blob") {
        cb(null);
        return;
      }
      const size = q > 0.75 ? 500 : 50;
      cb(new Blob([new Uint8Array(size)], { type: "image/jpeg" }));
    });

    vi.stubGlobal("document", {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => (mode === "no-ctx" ? null : { drawImage }),
        toBlob,
      }),
    });

    vi.stubGlobal(
      "Image",
      class MockImage {
        width = 800;
        height = 600;
        onload: (() => void) | null = null;
        set src(_value: string) {
          queueMicrotask(() => this.onload?.());
        }
      },
    );

    const file = new File([new Uint8Array(1000)], "portrait.png", { type: "image/png" });

    await expect(compressImage(file, 100)).rejects.toThrow("Canvas context not available");

    mode = "null-blob";
    await expect(compressImage(file, 100)).rejects.toThrow("Canvas to Blob failed");

    mode = "shrink";
    const compressed = await compressImage(file, 100);
    expect(compressed.name).toBe("portrait.jpg");
    expect(compressed.type).toBe("image/jpeg");
    expect(drawImage).toHaveBeenCalled();
    expect(toBlob).toHaveBeenCalledTimes(3);
  });
});
