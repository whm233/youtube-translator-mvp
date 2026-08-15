import { describe, expect, it } from "vitest";
import { DEFAULT_USER_SETTINGS } from "../src/lib/storage/settingsStorage";
import { createPopupStartMessage } from "../src/popup/startMessage";

describe("createPopupStartMessage", () => {
  it("locks the MVP to Alibaba Qwen BYOK and Chinese subtitles", () => {
    expect(
      createPopupStartMessage({
        ...DEFAULT_USER_SETTINGS,
        translationProvider: "soniox",
        serviceMode: "managed",
        defaultTargetLanguage: "ja"
      })
    ).toMatchObject({
      serviceMode: "byok",
      provider: "qwen",
      targetLanguage: "zh",
      subtitleEnabled: true,
      showSourceTranscript: false
    });
  });

  it("keeps original tab audio enabled and never requests translated audio playback", () => {
    expect(
      createPopupStartMessage({
        ...DEFAULT_USER_SETTINGS,
        originalVolume: 0,
        muteOriginalOnStart: true,
        translationVolume: 1
      })
    ).toMatchObject({
      originalVolume: 1,
      translationVolume: 0
    });
  });
});
