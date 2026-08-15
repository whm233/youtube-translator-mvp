import type { ExtensionMessage } from "../types/messages";
import type { UserSettings } from "../types/settings";

type PopupStartMessage = Extract<ExtensionMessage, { type: "POPUP_START_TRANSLATION" }>;

/**
 * The MVP deliberately fixes the public flow to Alibaba Qwen BYOK and Chinese
 * subtitles. Keeping this normalization here prevents old stored settings from
 * re-enabling an unfinished provider, source transcript, or muted tab audio.
 */
export function createPopupStartMessage(_settings: UserSettings): PopupStartMessage {
  return {
    type: "POPUP_START_TRANSLATION",
    serviceMode: "byok",
    provider: "qwen",
    targetLanguage: "zh",
    originalVolume: 1,
    translationVolume: 0,
    subtitleEnabled: true,
    showSourceTranscript: false
  };
}
