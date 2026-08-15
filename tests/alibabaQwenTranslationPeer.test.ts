import { describe, expect, it, vi } from "vitest";
import {
  ALIBABA_QWEN_LIVE_TRANSLATE_MODEL,
  AlibabaQwenTranslationPeer,
  createQwenSessionUpdate,
  exchangeAlibabaQwenSdpOffer,
  parseAlibabaQwenEvent
} from "../src/offscreen/alibabaQwenTranslationPeer";

describe("Alibaba Qwen realtime translation", () => {
  it("builds a Chinese live-translation session without embedding a key", () => {
    const sessionUpdate = createQwenSessionUpdate("zh");
    const serialized = JSON.stringify(sessionUpdate);

    expect(sessionUpdate).toMatchObject({
      type: "session.update",
      session: {
        modalities: ["text"],
        translation: { language: "zh" },
        input_audio_transcription: {
          model: "qwen3-asr-flash-realtime"
        }
      }
    });
    expect(serialized).not.toContain("Authorization");
    expect(serialized).not.toContain("Bearer");
  });

  it("maps Qwen text increments and final events to subtitle messages", () => {
    expect(
      parseAlibabaQwenEvent(
        JSON.stringify({ type: "response.text.text", text: "你好" })
      )
    ).toMatchObject([
      { transcriptType: "translation", delta: "你好", final: false }
    ]);

    expect(
      parseAlibabaQwenEvent(
        JSON.stringify({ type: "response.text.done", text: "你好，世界" })
      )
    ).toMatchObject([
      { transcriptType: "translation", delta: "你好，世界", final: true }
    ]);

    expect(
      parseAlibabaQwenEvent(
        JSON.stringify({ type: "response.audio_transcript.delta", delta: "测试" })
      )
    ).toMatchObject([
      { transcriptType: "translation", delta: "测试", final: false }
    ]);

    expect(
      parseAlibabaQwenEvent(
        JSON.stringify({ type: "response.text.text", text: "确认", stash: "中" })
      )
    ).toMatchObject([
      { transcriptType: "translation", delta: "确认中", final: false }
    ]);
  });

  it("posts SDP to the configured workspace endpoint and redacts the key", async () => {
    const apiKey = ["sk", "qwen-test-secret-123456"].join("-");
    let requestUrl: RequestInfo | URL | undefined;
    let requestInit: RequestInit | undefined;
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      requestUrl = input;
      requestInit = init;
      return { ok: true, status: 201, text: async () => "answer-sdp" };
    });

    await expect(
      exchangeAlibabaQwenSdpOffer("offer-sdp", apiKey, fetchFn)
    ).resolves.toBe("answer-sdp");

    expect(String(requestUrl)).toContain(
      `model=${encodeURIComponent(ALIBABA_QWEN_LIVE_TRANSLATE_MODEL)}`
    );
    expect(requestInit).toMatchObject({
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/sdp"
      },
      body: "offer-sdp"
    });
    expect(requestInit?.body).not.toContain(apiKey);
  });

  it("redacts the API key from failed SDP exchange errors", async () => {
    const apiKey = ["sk", "qwen-test-secret-987654"].join("-");
    const fetchFn = vi.fn(async () => ({
      ok: false,
      status: 401,
      text: async () => `invalid ${apiKey}`
    }));

    await expect(
      exchangeAlibabaQwenSdpOffer("offer-sdp", apiKey, fetchFn)
    ).rejects.toMatchObject({
      code: "WEBRTC_FAILED",
      message: "Alibaba Qwen returned 401: invalid sk-REDACTED"
    });
  });
});


describe("Alibaba Qwen WebRTC session ordering", () => {
  it("waits for session.created and sends the update on the server channel", async () => {
    const localChannel = new FakeDataChannel();
    const serverChannel = new FakeDataChannel();
    const peerConnection = new FakePeerConnection(localChannel);
    const gatedTrack = { enabled: true, stop: vi.fn() };
    const sourceTrack = {
      clone: vi.fn(() => gatedTrack)
    };
    const callbacks = {
      onTranscriptDelta: vi.fn(),
      onError: vi.fn(),
      onConnected: vi.fn()
    };
    const peer = new AlibabaQwenTranslationPeer(
      () => peerConnection as unknown as RTCPeerConnection,
      vi.fn(async () => ({ ok: true, status: 200, text: async () => "answer-sdp" }))
    );

    await peer.start({
      sourceStream: {
        getAudioTracks: () => [sourceTrack]
      } as unknown as MediaStream,
      apiKey: "qwen-test-key",
      targetLanguage: "zh",
      callbacks
    });

    expect(localChannel.sent).toHaveLength(0);
    expect(gatedTrack.enabled).toBe(false);
    expect(peerConnection.audioSender.replaceTrack).toHaveBeenCalledWith(null);

    peerConnection.emitRemoteChannel(serverChannel);
    serverChannel.emitMessage({ type: "session.created" });

    expect(serverChannel.sent).toHaveLength(1);
    expect(JSON.parse(serverChannel.sent[0])).toMatchObject({
      type: "session.update",
      session: { translation: { language: "zh" } }
    });
    expect(gatedTrack.enabled).toBe(true);
    expect(peerConnection.audioSender.replaceTrack).toHaveBeenLastCalledWith(gatedTrack);

    serverChannel.emitMessage({ type: "session.updated" });
    expect(gatedTrack.enabled).toBe(true);
    expect(callbacks.onConnected).toHaveBeenCalledTimes(1);

    peer.close();
    expect(gatedTrack.stop).toHaveBeenCalledTimes(1);
  });
});

class FakeDataChannel {
  readonly label: string;
  readyState: RTCDataChannelState = "open";
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onclose: ((event: Event) => void) | null = null;
  readonly sent: string[] = [];

  constructor(label = "txt") {
    this.label = label;
  }

  send(message: string): void {
    this.sent.push(message);
  }

  close(): void {
    this.readyState = "closed";
    this.onclose?.(new Event("close"));
  }

  emitMessage(message: Record<string, unknown>): void {
    this.onmessage?.({ data: JSON.stringify(message) } as MessageEvent);
  }
}

class FakePeerConnection {
  connectionState: RTCPeerConnectionState = "new";
  iceGatheringState: RTCIceGatheringState = "complete";
  localDescription: RTCSessionDescriptionInit | null = null;
  onconnectionstatechange: ((event: Event) => void) | null = null;
  ondatachannel: ((event: RTCDataChannelEvent) => void) | null = null;
  readonly tracks: MediaStreamTrack[] = [];

  readonly audioSender = {
    replaceTrack: vi.fn(async (_track: MediaStreamTrack | null) => undefined)
  };

  constructor(readonly localChannel: FakeDataChannel) {}

  addTrack(track: MediaStreamTrack): RTCRtpSender {
    this.tracks.push(track);
    return this.audioSender as unknown as RTCRtpSender;
  }

  createDataChannel(): RTCDataChannel {
    return this.localChannel as unknown as RTCDataChannel;
  }

  async createOffer(): Promise<RTCSessionDescriptionInit> {
    return { type: "offer", sdp: "offer-sdp" };
  }

  async setLocalDescription(description: RTCSessionDescriptionInit): Promise<void> {
    this.localDescription = description;
  }

  async setRemoteDescription(): Promise<void> {
    return undefined;
  }

  close(): void {
    this.connectionState = "closed";
  }

  emitRemoteChannel(channel: FakeDataChannel): void {
    this.ondatachannel?.({ channel } as unknown as RTCDataChannelEvent);
  }
}
