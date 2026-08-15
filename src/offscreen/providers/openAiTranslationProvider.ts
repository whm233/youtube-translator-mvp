import { ExtensionError } from "../../lib/errors/errors";
import { RealtimeTranslationPeer } from "../realtimeTranslationPeer";
import type { TranslationProvider } from "./translationProvider";

type RealtimePeerLike = Pick<RealtimeTranslationPeer, "start" | "close">;

type OpenAiTranslationProviderOptions = {
  sourceStream: MediaStream;
  clientSecret: string;
  onConnected: () => void | Promise<void>;
  onError: (message: string) => void | Promise<void>;
  createPeer?: () => RealtimePeerLike;
};

/** Adapts OpenAI's WebRTC translation session to the provider boundary. */
export class OpenAiTranslationProvider implements TranslationProvider {
  private peer?: RealtimePeerLike;
  private transcriptCallback?: (event: { text: string; isFinal: boolean }) => void;

  constructor(private readonly options: OpenAiTranslationProviderOptions) {}

  onTranscript(callback: (event: { text: string; isFinal: boolean }) => void): void {
    this.transcriptCallback = callback;
  }

  async start({ streamId, targetLanguage }: { streamId: string; targetLanguage: "zh" }): Promise<void> {
    if (streamId.trim() === "") {
      throw new ExtensionError("TAB_CAPTURE_FAILED", "Chrome returned an empty tab stream ID.");
    }

    if (targetLanguage !== "zh") {
      throw new ExtensionError("UNKNOWN_ERROR", "This MVP only supports Chinese subtitles.");
    }

    const peer = this.options.createPeer?.() ?? new RealtimeTranslationPeer();
    this.peer = peer;

    await peer.start({
      sourceStream: this.options.sourceStream,
      clientSecret: this.options.clientSecret,
      callbacks: {
        onConnected: this.options.onConnected,
        onError: this.options.onError,
        onRemoteAudioStream: () => undefined,
        onTranscriptDelta: (message) => {
          if (message.transcriptType !== "translation") {
            return;
          }

          this.transcriptCallback?.({
            text: message.delta,
            isFinal: message.final === true
          });
        }
      }
    });
  }

  async stop(): Promise<void> {
    this.peer?.close();
    this.peer = undefined;
  }
}
