import { ALIBABA_QWEN_WEBRTC_URL } from "../lib/constants/endpoints";
import { ExtensionError } from "../lib/errors/errors";
import { redactError, redactSecret } from "../security/redaction";
import type { ExtensionMessage } from "../types/messages";

export const ALIBABA_QWEN_LIVE_TRANSLATE_MODEL = "qwen3.5-livetranslate-flash-realtime";

type TranscriptDeltaMessage = Extract<ExtensionMessage, { type: "TRANSCRIPT_DELTA" }>;

type ParsedQwenEvent = {
  type: string;
  text?: string;
  stash?: string;
  delta?: string;
  transcript?: string;
};

export type AlibabaQwenTranslationPeerCallbacks = {
  onTranscriptDelta: (message: TranscriptDeltaMessage) => void | Promise<void>;
  onError: (message: string) => void | Promise<void>;
  onConnected: () => void | Promise<void>;
};

export type StartAlibabaQwenTranslationPeerOptions = {
  sourceStream: MediaStream;
  apiKey: string;
  targetLanguage: "zh";
  callbacks: AlibabaQwenTranslationPeerCallbacks;
};

type FetchLike = (
  input: RequestInfo | URL,
  init?: RequestInit
) => Promise<Pick<Response, "ok" | "status" | "text">>;

type PeerConnectionFactory = () => RTCPeerConnection;

export class AlibabaQwenTranslationPeer {
  private peerConnection?: RTCPeerConnection;
  private dataChannel?: RTCDataChannel;
  private closedByCaller = false;
  private sessionCreated = false;
  private sessionUpdateSent = false;
  private sessionUpdated = false;
  private connectedNotified = false;
  private gatedAudioTrack?: MediaStreamTrack;
  private audioSender?: RTCRtpSender;
  private lastCumulativeText = "";

  constructor(
    private readonly peerConnectionFactory: PeerConnectionFactory = () =>
      new RTCPeerConnection({ iceServers: [] }),
    private readonly fetchFn: FetchLike = fetchWithGlobalThis
  ) {}

  async start({ sourceStream, apiKey, targetLanguage, callbacks }: StartAlibabaQwenTranslationPeerOptions): Promise<void> {
    if (apiKey.trim() === "") {
      throw new ExtensionError("API_KEY_MISSING");
    }

    if (targetLanguage !== "zh") {
      throw new ExtensionError("UNKNOWN_ERROR", "This MVP only supports Chinese subtitles.");
    }

    const [audioTrack] = sourceStream.getAudioTracks();

    if (audioTrack === undefined) {
      throw new ExtensionError("NO_AUDIO_TRACK");
    }

    const peerConnection = this.peerConnectionFactory();
    this.peerConnection = peerConnection;
    this.closedByCaller = false;
    this.sessionCreated = false;
    this.sessionUpdateSent = false;
    this.sessionUpdated = false;
    this.connectedNotified = false;
    this.lastCumulativeText = "";

    // Do not let VAD consume tab audio before session.update is accepted.
    // Clone the track so the original tab-audio track keeps feeding the player.
    const gatedAudioTrack = audioTrack.clone();
    gatedAudioTrack.enabled = false;
    this.gatedAudioTrack = gatedAudioTrack;
    this.audioSender = peerConnection.addTrack(gatedAudioTrack, sourceStream);
    // Keep the m=audio section for SDP negotiation, but send no media until
    // Qwen creates the session and accepts our session.update.
    await this.audioSender.replaceTrack(null);
    peerConnection.onconnectionstatechange = () => {
      if (peerConnection.connectionState === "connected") {
        return;
      }

      if (
        !this.closedByCaller &&
        (peerConnection.connectionState === "disconnected" ||
          peerConnection.connectionState === "failed")
      ) {
        reportError(callbacks, `Alibaba Qwen WebRTC connection ${peerConnection.connectionState}.`);
      }
    };

    const dataChannel = peerConnection.createDataChannel("oai-events");
    this.dataChannel = dataChannel;
    attachDataChannel(
      dataChannel,
      callbacks,
      () => this.closedByCaller,
      (data, channel) => this.handleData(data, channel, targetLanguage, callbacks)
    );

    peerConnection.ondatachannel = ({ channel }) => {
      attachDataChannel(
        channel,
        callbacks,
        () => this.closedByCaller,
        (data, receivedChannel) =>
          this.handleData(data, receivedChannel, targetLanguage, callbacks)
      );
    };

    const offer = await createLocalOffer(peerConnection);
    const answerSdp = await exchangeAlibabaQwenSdpOffer(
      offer.sdp ?? "",
      apiKey,
      this.fetchFn
    );

    await peerConnection.setRemoteDescription({
      type: "answer",
      sdp: normalizeSdp(answerSdp)
    });
  }

  close(): void {
    this.closedByCaller = true;
    if (this.gatedAudioTrack !== undefined) {
      this.gatedAudioTrack.enabled = false;
      this.gatedAudioTrack.stop();
    }
    this.gatedAudioTrack = undefined;
    this.audioSender = undefined;
    this.dataChannel?.close();
    this.peerConnection?.close();
    this.dataChannel = undefined;
    this.peerConnection = undefined;
    this.sessionCreated = false;
    this.sessionUpdateSent = false;
    this.sessionUpdated = false;
    this.connectedNotified = false;
    this.lastCumulativeText = "";
  }

  private sendSessionUpdate(channel: RTCDataChannel, targetLanguage: "zh"): void {
    if (
      !this.sessionCreated ||
      this.sessionUpdateSent ||
      channel.readyState !== "open"
    ) {
      return;
    }

    channel.send(JSON.stringify(createQwenSessionUpdate(targetLanguage)));
    this.sessionUpdateSent = true;
  }

  private handleData(
    data: unknown,
    channel: RTCDataChannel,
    targetLanguage: "zh",
    callbacks: AlibabaQwenTranslationPeerCallbacks
  ): void {
    const event = parseQwenEvent(data);

    if (event === undefined) {
      return;
    }

    if (event.type === "session.created") {
      this.sessionCreated = true;
      if (this.gatedAudioTrack !== undefined) {
        this.gatedAudioTrack.enabled = true;
      }
      void this.audioSender?.replaceTrack(this.gatedAudioTrack ?? null).catch((error) => {
        reportError(callbacks, redactError(error));
      });
      this.sendSessionUpdate(channel, targetLanguage);
      return;
    }

    if (event.type === "session.updated") {
      this.sessionUpdated = true;
      if (this.gatedAudioTrack !== undefined) {
        this.gatedAudioTrack.enabled = true;
      }
      if (!this.connectedNotified) {
        this.connectedNotified = true;
        runCallback(() => callbacks.onConnected());
      }
      return;
    }

    if (event.type === "error") {
      throw new ExtensionError("DATA_CHANNEL_FAILED", redactSecret(extractErrorMessage(event)));
    }

    if (isCumulativeTextEvent(event.type)) {
      const text = `${event.text ?? ""}${event.stash ?? ""}`;
      const delta = text.startsWith(this.lastCumulativeText)
        ? text.slice(this.lastCumulativeText.length)
        : text;
      this.lastCumulativeText = text;
      emitTranscript(callbacks, delta, false);
      return;
    }

    if (isDeltaTextEvent(event.type)) {
      emitTranscript(callbacks, event.delta ?? event.text ?? "", false);
      return;
    }

    if (isDoneTextEvent(event.type)) {
      const text = event.text ?? event.transcript ?? "";
      const delta = text.startsWith(this.lastCumulativeText)
        ? text.slice(this.lastCumulativeText.length)
        : text;
      this.lastCumulativeText = "";
      emitTranscript(callbacks, delta, true);
    }
  }
}

export function createQwenSessionUpdate(targetLanguage: "zh"): Record<string, unknown> {
  return {
    event_id: createEventId(),
    type: "session.update",
    session: {
      modalities: ["text"],
      input_audio_format: "pcm",
      input_audio_transcription: {
        model: "qwen3-asr-flash-realtime"
      },
      translation: {
        language: targetLanguage
      },
      turn_detection: {
        type: "server_vad",
        silence_duration_ms: 800
      }
    }
  };
}

export function parseAlibabaQwenEvent(data: unknown): TranscriptDeltaMessage[] {
  const event = parseQwenEvent(data);

  if (event === undefined || event.type === "error") {
    return [];
  }

  if (isCumulativeTextEvent(event.type) || isDeltaTextEvent(event.type)) {
    const text = `${event.text ?? event.delta ?? ""}${event.stash ?? ""}`;
    return text === "" ? [] : [createTranscriptMessage(text, false)];
  }

  if (isDoneTextEvent(event.type)) {
    const text = event.text ?? event.transcript ?? "";
    return text === "" ? [] : [createTranscriptMessage(text, true)];
  }

  return [];
}

export async function exchangeAlibabaQwenSdpOffer(
  offerSdp: string,
  apiKey: string,
  fetchFn: FetchLike = fetchWithGlobalThis,
  endpoint = ALIBABA_QWEN_WEBRTC_URL
): Promise<string> {
  const url = new URL(endpoint);
  url.searchParams.set("model", ALIBABA_QWEN_LIVE_TRANSLATE_MODEL);

  let response: Awaited<ReturnType<FetchLike>>;

  try {
    response = await fetchFn(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/sdp"
      },
      body: offerSdp
    });
  } catch (error) {
    throw new ExtensionError("WEBRTC_FAILED", redactError(error));
  }

  const responseText = await response.text();

  if (!response.ok) {
    throw new ExtensionError(
      "WEBRTC_FAILED",
      redactSecret(`Alibaba Qwen returned ${response.status}: ${responseText}`)
    );
  }

  if (responseText.trim() === "") {
    throw new ExtensionError("WEBRTC_FAILED", "Alibaba Qwen returned an empty SDP answer.");
  }

  return responseText;
}

function attachDataChannel(
  channel: RTCDataChannel,
  callbacks: AlibabaQwenTranslationPeerCallbacks,
  isClosed: () => boolean,
  onData: (data: unknown, channel: RTCDataChannel) => void
): void {
  channel.onmessage = ({ data }) => {
    try {
      onData(data, channel);
    } catch (error) {
      reportError(callbacks, redactError(error));
    }
  };
  channel.onerror = () => {
    if (!isClosed()) {
      reportError(callbacks, "Alibaba Qwen data channel reported an error.");
    }
  };
  channel.onclose = () => {
    if (!isClosed()) {
      reportError(callbacks, "Alibaba Qwen data channel closed before the session was stopped.");
    }
  };
}

async function createLocalOffer(peerConnection: RTCPeerConnection): Promise<RTCSessionDescriptionInit> {
  try {
    const offer = await peerConnection.createOffer();
    await peerConnection.setLocalDescription(offer);
    await waitForIceGathering(peerConnection);
    return peerConnection.localDescription ?? offer;
  } catch {
    throw new ExtensionError("SDP_OFFER_FAILED");
  }
}

async function waitForIceGathering(peerConnection: RTCPeerConnection): Promise<void> {
  if (peerConnection.iceGatheringState === "complete") {
    return;
  }

  await new Promise<void>((resolve) => {
    const timeout = setTimeout(resolve, 5_000);
    peerConnection.onicegatheringstatechange = () => {
      if (peerConnection.iceGatheringState === "complete") {
        clearTimeout(timeout);
        resolve();
      }
    };
  });
}

function normalizeSdp(sdp: string): string {
  const normalized = sdp.trim().replace(/\r?\n/g, "\r\n");
  return normalized.endsWith("\r\n") ? normalized : `${normalized}\r\n`;
}

function createEventId(): string {
  const randomUuid = globalThis.crypto?.randomUUID?.();
  return `event_${randomUuid ?? `${Date.now()}_${Math.random().toString(16).slice(2)}`}`;
}

function parseQwenEvent(data: unknown): ParsedQwenEvent | undefined {
  if (typeof data !== "string") {
    return undefined;
  }

  try {
    const parsed = JSON.parse(data) as unknown;
    return isRecord(parsed) && typeof parsed.type === "string"
      ? parsed as ParsedQwenEvent
      : undefined;
  } catch {
    return undefined;
  }
}

function isCumulativeTextEvent(type: string): boolean {
  return type === "response.text.text" || type === "response.audio_transcript.text";
}

function isDeltaTextEvent(type: string): boolean {
  return type === "response.text.delta" || type === "response.audio_transcript.delta";
}

function isDoneTextEvent(type: string): boolean {
  return type === "response.text.done" || type === "response.audio_transcript.done";
}

function emitTranscript(
  callbacks: AlibabaQwenTranslationPeerCallbacks,
  text: string,
  isFinal: boolean
): void {
  if (text === "" && !isFinal) {
    return;
  }
  runCallbackWithErrorReporting(() => callbacks.onTranscriptDelta(createTranscriptMessage(text, isFinal)), callbacks);
}

function createTranscriptMessage(text: string, isFinal: boolean): TranscriptDeltaMessage {
  return {
    type: "TRANSCRIPT_DELTA",
    transcriptType: "translation",
    delta: text,
    final: isFinal,
    timestampMs: Date.now()
  };
}

function extractErrorMessage(event: ParsedQwenEvent): string {
  const error = (event as unknown as Record<string, unknown>).error;

  if (typeof error === "string") {
    return error;
  }

  if (isRecord(error) && typeof error.message === "string") {
    return error.message;
  }

  return "Alibaba Qwen realtime translation error.";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function fetchWithGlobalThis(input: RequestInfo | URL, init?: RequestInit): ReturnType<FetchLike> {
  return globalThis.fetch(input, init);
}

function runCallback(callback: () => void | Promise<void>): void {
  try {
    void Promise.resolve(callback()).catch(() => undefined);
  } catch {
    // Event callbacks must never escape into browser event handlers.
  }
}

function runCallbackWithErrorReporting(
  callback: () => void | Promise<void>,
  callbacks: AlibabaQwenTranslationPeerCallbacks
): void {
  try {
    void Promise.resolve(callback()).catch((error) => reportError(callbacks, redactError(error)));
  } catch (error) {
    reportError(callbacks, redactError(error));
  }
}

function reportError(
  callbacks: Pick<AlibabaQwenTranslationPeerCallbacks, "onError">,
  message: string
): void {
  runCallback(() => callbacks.onError(redactSecret(message)));
}
