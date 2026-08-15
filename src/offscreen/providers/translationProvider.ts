/**
 * Provider boundary for the subtitle pipeline. The public MVP uses Alibaba Qwen
 * today, while the message contract stays provider-neutral for future providers.
 */
export interface TranslationProvider {
  start(options: {
    streamId: string;
    targetLanguage: "zh";
  }): Promise<void>;

  onTranscript(callback: (event: { text: string; isFinal: boolean }) => void): void;

  stop(): Promise<void>;
}
