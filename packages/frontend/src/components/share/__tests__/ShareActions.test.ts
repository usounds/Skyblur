import { describe, expect, it } from "vitest";

import { buildNativeShareData, buildShareTextForX } from "../ShareActions";

describe("buildShareTextForX", () => {
  it("uses the masked post text when available", () => {
    expect(buildShareTextForX("I love ○○○○○!", "fallback", "https://skyblur.uk/post/example/1")).toBe("I love ○○○○○!");
  });

  it("falls back when the post text is empty", () => {
    expect(buildShareTextForX("   ", "Read on Skyblur", "https://skyblur.uk/post/example/1")).toBe("Read on Skyblur");
  });

  it("leaves ample room for Japanese text, the shared URL and an ellipsis", () => {
    const url = "https://skyblur.uk/post/example/1";
    const result = buildShareTextForX("あ".repeat(300), "fallback", url);
    // URL: 33 code points, separator: 2, ellipsis: 1; all counted twice.
    expect(result).toBe(`${"あ".repeat(64)}…`);
    expect(result.endsWith("…")).toBe(true);
  });

  it("reserves additional room for longer shared URLs", () => {
    const shortUrl = "https://skyblur.uk/p/1";
    const longUrl = "https://skyblur.uk/post/example/1234567890";

    expect(buildShareTextForX("あ".repeat(300), "fallback", longUrl).length).toBeLessThanOrEqual(
      buildShareTextForX("あ".repeat(300), "fallback", shortUrl).length);
  });

  it("keeps the observed preview URL example within the composer margin", () => {
    const text = "相当怪文書気味なので自分のサービスで。 ATProto Dashboardは当初は「bookmarkを名乗るコレクションがいっぱいあるような気がするけど総量がわからん」からスタートしたような記憶があります。 その後、お世辞にもアプリが作りやすいインフラでもなく、ユニークユーザー数…";
    const url = "https://preview.skyblur.uk/post/did:plc:rgdcflm4ylsl6udghmtblydc/3lxkkzkbdicf7";
    const result = buildShareTextForX(text, "fallback", url);

    expect(Array.from(`${result}\n\n${url}`).length * 2).toBeLessThanOrEqual(200);
  });

  it("overcounts ASCII too and normalizes combining characters", () => {
    expect(buildShareTextForX("a".repeat(300), "fallback", "https://skyblur.uk/post/example/1")).toBe(`${"a".repeat(64)}…`);
    expect(buildShareTextForX("cafe\u0301", "fallback", "https://skyblur.uk/p/1")).toBe("café");
  });

  it("keeps complete family emoji graphemes", () => {
    const emoji = "👨‍👩‍👧‍👦";
    const result = buildShareTextForX(emoji.repeat(50), "fallback", "https://skyblur.uk/p/1");
    expect(result).toBe(`${emoji.repeat(10)}…`);
  });

  it("reserves 23 per short embedded URL", () => {
    const result = buildShareTextForX("a.co ".repeat(50), "fallback", "https://skyblur.uk/p/1");
    expect(result.split("a.co").length - 1).toBeLessThanOrEqual(7);
  });
});

describe("buildNativeShareData", () => {
  it("shares only text with the post URL embedded", () => {
    expect(buildNativeShareData("Skyblur", "I love ○○○○○!", "https://skyblur.uk/post/example/1")).toEqual({
      text: "I love ○○○○○!\n\nhttps://skyblur.uk/post/example/1",
    });
  });
});
