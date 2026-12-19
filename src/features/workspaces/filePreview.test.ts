import { describe, expect, it } from "vitest";
import { decodeFilePreview, formatFileSize, MAX_PREVIEW_BYTES } from "./filePreview";

function encode(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes));
}

describe("decodeFilePreview", () => {
  it("decodes UTF-8 text with its byte size", () => {
    const encoded = encode(new TextEncoder().encode("第一行\nsecond"));

    expect(decodeFilePreview("notes.md", encoded)).toEqual({
      kind: "text",
      content: "第一行\nsecond",
      byteSize: 16,
      truncated: false,
    });
  });

  it("keeps images as data URLs", () => {
    expect(decodeFilePreview("logo.png", "AQID")).toEqual({
      kind: "image",
      dataUrl: "data:image/png;base64,AQID",
      byteSize: 3,
    });
  });

  it("stops at the byte limit without splitting UTF-8 characters", () => {
    for (const [length, suffix] of [[200000, "x"], [199999, "中文"], [199997, "🚢!"]] as const) {
      const prefix = "a".repeat(length);
      const data = btoa(prefix + String.fromCharCode(...new TextEncoder().encode(suffix)));
      const preview = decodeFilePreview("notes.md", data);
      expect(preview.kind === "text" && preview.truncated && preview.content === prefix).toBe(true);
    }
  });

  it("does not render binary bytes as source text", () => {
    expect(decodeFilePreview("program.exe", encode(new Uint8Array([1, 0, 2])))).toEqual({
      kind: "binary",
      byteSize: 3,
    });
  });

  it("does not create a data URL for oversized previews", () => {
    const encoded = "A".repeat(Math.ceil((MAX_PREVIEW_BYTES + 1) * 4 / 3));
    expect(decodeFilePreview("large.log", encoded).kind).toBe("tooLarge");
    expect(decodeFilePreview("large.png", encoded)).toEqual({ kind: "tooLarge", byteSize: expect.any(Number) });
  });
});

describe("formatFileSize", () => {
  it("uses compact readable units", () => {
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(2_048)).toBe("2.0 KB");
  });
});
