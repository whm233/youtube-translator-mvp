import { describe, expect, it, vi } from "vitest";
import { OpenAiTranslationProvider } from "../src/offscreen/providers/openAiTranslationProvider";
import type { RealtimeTranslationPeer } from "../src/offscreen/realtimeTranslationPeer";

describe("OpenAiTranslationProvider", () => {
  it("forwards only translated transcript text through the provider interface", async () => {
    let callbacks: Parameters<RealtimeTranslationPeer["start"]>[0]["callbacks"] | undefined;
    const peer = {
      start: vi.fn(async (options: Parameters<RealtimeTranslationPeer["start"]>[0]) => {
        callbacks = options.callbacks;
      }),
      close: vi.fn()
    } as unknown as Pick<RealtimeTranslationPeer, "start" | "close">;
    const onTranscript = vi.fn();
    const onConnected = vi.fn();
    const onError = vi.fn();
    const provider = new OpenAiTranslationProvider({
      sourceStream: {} as MediaStream,
      clientSecret: "ek_test_client_secret",
      onConnected,
      onError,
      createPeer: () => peer
    });
    provider.onTranscript(onTranscript);

    await provider.start({ streamId: "tab-stream", targetLanguage: "zh" });
    await callbacks?.onTranscriptDelta({
      type: "TRANSCRIPT_DELTA",
      transcriptType: "source",
      delta: "hello"
    });
    await callbacks?.onTranscriptDelta({
      type: "TRANSCRIPT_DELTA",
      transcriptType: "translation",
      delta: "你好",
      final: true
    });

    expect(peer.start).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceStream: expect.any(Object),
        clientSecret: "ek_test_client_secret"
      })
    );
    expect(onTranscript).toHaveBeenCalledWith({ text: "你好", isFinal: true });

    await provider.stop();
    expect(peer.close).toHaveBeenCalledTimes(1);
  });

  it("rejects empty stream IDs before opening a peer", async () => {
    const peer = {
      start: vi.fn(async () => undefined),
      close: vi.fn()
    } as unknown as Pick<RealtimeTranslationPeer, "start" | "close">;
    const provider = new OpenAiTranslationProvider({
      sourceStream: {} as MediaStream,
      clientSecret: "ek_test_client_secret",
      onConnected: vi.fn(),
      onError: vi.fn(),
      createPeer: () => peer
    });

    await expect(provider.start({ streamId: "", targetLanguage: "zh" })).rejects.toMatchObject({
      code: "TAB_CAPTURE_FAILED"
    });
    expect(peer.start).not.toHaveBeenCalled();
  });
});
