import { describe, expect, it } from "vitest";
import { getStatusDetail, STATUS_LABELS } from "../src/popup/statusText";

describe("popup status text", () => {
  it("uses already user-facing error messages without wrapping them again", () => {
    expect(getStatusDetail("error", "CLIENT_SECRET_FAILED", "无法创建阿里云 Qwen 实时翻译会话。")).toBe(
      "无法创建阿里云 Qwen 实时翻译会话。"
    );
  });

  it("falls back to an error-code message when no detail is available", () => {
    expect(getStatusDetail("error", "API_KEY_MISSING")).toContain("阿里云百炼 API Key");
  });

  it("provides Chinese status labels", () => {
    expect(STATUS_LABELS.connected).toBe("实时翻译中");
  });
});
