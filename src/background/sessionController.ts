import { getUserFacingErrorMessage } from "../lib/errors/userFacingMessages";
import { AlibabaQwenApiKeyService } from "./alibabaQwenApiKeyService";
import { ExtensionError, type ErrorCode } from "../lib/errors/errors";
import type { SessionStateStore, SessionSnapshot } from "../lib/state/sessionState";
import type { TranslationProvider } from "../lib/constants/providers";
import { redactError } from "../security/redaction";
import type { ExtensionMessage, SessionStatus } from "../types/messages";
import type { ContentScriptController } from "./contentScriptController";
import type { ManagedSessionService } from "./managedSessionService";
import type { OpenAiClientSecretService } from "./openaiClientSecretService";
import type { OffscreenController } from "./offscreenController";
import type { SonioxTemporaryKeyService } from "./sonioxTemporaryKeyService";
import type { TabCaptureController } from "./tabCaptureController";
import type { UsageController } from "./usageController";

type StatusMessage = Extract<ExtensionMessage, { type: "SESSION_STATUS" }>;
type PopupStartMessage = Extract<ExtensionMessage, { type: "POPUP_START_TRANSLATION" }>;
type PopupStopMessage = Extract<ExtensionMessage, { type: "POPUP_STOP_TRANSLATION" }>;
type VolumeUpdateMessage = Extract<ExtensionMessage, { type: "VOLUME_UPDATE" }>;
type TranscriptDeltaMessage = Extract<ExtensionMessage, { type: "TRANSCRIPT_DELTA" }>;

type StatusPublisher = (message: StatusMessage) => Promise<void>;

const OFFSCREEN_HEARTBEAT_TIMEOUT_MS = 10_000;
const OFFSCREEN_ACTIVE_STATUSES = new Set<SessionStatus>([
  "preparing",
  "capturing",
  "connecting",
  "connected"
]);

export class BackgroundSessionController {
  private activeProvider: TranslationProvider = "qwen";
  private demoTimer?: ReturnType<typeof setInterval>;
  private stopFallbackTimer?: ReturnType<typeof setTimeout>;
  private offscreenWatchdogTimer?: ReturnType<typeof setTimeout>;
  private sessionKind?: "demo" | "realtime";

  constructor(
    private readonly sessionState: SessionStateStore,
    private readonly publishStatus: StatusPublisher,
    private readonly tabCaptureController?: TabCaptureController,
    private readonly offscreenController?: OffscreenController,
    private readonly openAiClientSecretService?: OpenAiClientSecretService,
    private readonly contentScriptController?: ContentScriptController,
    private readonly usageController?: UsageController,
    private readonly sonioxTemporaryKeyService?: SonioxTemporaryKeyService,
    private readonly managedSessionService?: ManagedSessionService,
    private readonly alibabaQwenApiKeyService?: AlibabaQwenApiKeyService
  ) {}

  async startTranslation(message: PopupStartMessage): Promise<void> {
    try {
      await this.publishSnapshot(this.sessionState.startPreparing());
      this.activeProvider = message.provider;
      this.sessionKind = "realtime";

      if (
        (this.tabCaptureController === undefined && message.capture === undefined) ||
        this.offscreenController === undefined ||
        (message.serviceMode === "managed" && this.managedSessionService === undefined) ||
        (message.serviceMode === "byok" &&
          message.provider === "openai" &&
          this.openAiClientSecretService === undefined) ||
        (message.serviceMode === "byok" &&
          message.provider === "soniox" &&
          this.sonioxTemporaryKeyService === undefined) ||
        (message.serviceMode === "byok" &&
          message.provider === "qwen" &&
          this.alibabaQwenApiKeyService === undefined)
      ) {
        throw new ExtensionError("UNKNOWN_ERROR", "Background session dependencies are missing.");
      }

      const tabAudioStream =
        message.capture ?? (await this.tabCaptureController!.getActiveTabAudioStream());
      await this.publishSnapshot(
        this.sessionState.setStatus("capturing", {
          activeTabId: tabAudioStream.tabId
        })
      );

      if (message.subtitleEnabled) {
        await this.contentScriptController?.injectOverlay(tabAudioStream.tabId);
        await this.contentScriptController?.initializeOverlay(tabAudioStream.tabId, {
          type: "OVERLAY_INIT",
          targetLanguage: message.targetLanguage,
          showSourceTranscript: message.showSourceTranscript
        });
      }

      await this.publishSnapshot(this.sessionState.setStatus("connecting"));

      if (message.serviceMode === "managed") {
        const managedSession = await this.managedSessionService!.createSession({
          provider: message.provider,
          targetLanguage: message.targetLanguage
        });

        await this.startOffscreenSession({
          type: "OFFSCREEN_START",
          provider: "managed",
          managedProvider: message.provider,
          tabId: tabAudioStream.tabId,
          streamId: tabAudioStream.streamId,
          sessionUrl: managedSession.sessionUrl,
          sessionToken: managedSession.sessionToken,
          realtimeOrigin: managedSession.realtimeOrigin,
          targetLanguage: message.targetLanguage,
          originalVolume: message.originalVolume,
          translationVolume: message.translationVolume,
          subtitleEnabled: message.provider === "soniox" ? true : message.subtitleEnabled,
          showSourceTranscript: message.showSourceTranscript
        });
        return;
      }

      if (message.provider === "qwen") {
        const apiKey = await this.alibabaQwenApiKeyService!.getApiKey();

        await this.startOffscreenSession({
          type: "OFFSCREEN_START",
          provider: "qwen",
          tabId: tabAudioStream.tabId,
          streamId: tabAudioStream.streamId,
          apiKey,
          targetLanguage: message.targetLanguage,
          originalVolume: message.originalVolume,
          translationVolume: message.translationVolume,
          subtitleEnabled: message.subtitleEnabled,
          showSourceTranscript: message.showSourceTranscript
        });
        return;
      }

      if (message.provider === "soniox") {
        const temporaryApiKey = await this.sonioxTemporaryKeyService!.createTemporaryKey();

        await this.startOffscreenSession({
          type: "OFFSCREEN_START",
          provider: "soniox",
          tabId: tabAudioStream.tabId,
          streamId: tabAudioStream.streamId,
          temporaryApiKey: temporaryApiKey.value,
          targetLanguage: message.targetLanguage,
          originalVolume: message.originalVolume,
          translationVolume: message.translationVolume,
          subtitleEnabled: message.subtitleEnabled,
          showSourceTranscript: message.showSourceTranscript
        });
        return;
      }

      const clientSecret = await this.openAiClientSecretService!.createClientSecret(
        message.targetLanguage
      );

      await this.startOffscreenSession({
        type: "OFFSCREEN_START",
        provider: "openai",
        tabId: tabAudioStream.tabId,
        streamId: tabAudioStream.streamId,
        clientSecret: clientSecret.value,
        targetLanguage: message.targetLanguage,
        originalVolume: message.originalVolume,
        translationVolume: message.translationVolume,
        subtitleEnabled: message.subtitleEnabled,
        showSourceTranscript: message.showSourceTranscript
      });
    } catch (error) {
      if (isSessionAlreadyRunning(error)) {
        await this.publishSnapshot(this.sessionState.getSnapshot());
        return;
      }
      await this.cleanupActiveSession("error");
      const [errorCode, errorMessage] = normalizeSessionError(error);
      await this.publishSnapshot(this.sessionState.setError(errorCode, errorMessage));
    }
  }

  async startDemoTranslation(): Promise<void> {
    try {
      await this.publishSnapshot(this.sessionState.startPreparing());
      this.sessionKind = "demo";

      if (this.tabCaptureController === undefined || this.contentScriptController === undefined) {
        throw new ExtensionError("UNKNOWN_ERROR", "Demo dependencies are missing.");
      }

      const activeTab = await this.tabCaptureController.getActiveTab();
      if (activeTab.id === undefined) {
        throw new ExtensionError("TAB_CAPTURE_FAILED", "Active tab has no tab ID.");
      }

      await this.publishSnapshot(
        this.sessionState.setStatus("capturing", { activeTabId: activeTab.id })
      );
      await this.contentScriptController.injectOverlay(activeTab.id);
      await this.contentScriptController.initializeOverlay(activeTab.id, {
        type: "OVERLAY_INIT",
        targetLanguage: "zh",
        showSourceTranscript: false
      });
      await this.publishSnapshot(this.sessionState.setConnected());

      const samples = [
        "这是演示模式：插件正在把网页中的语音翻译成中文。",
        "字幕会随着实时文本不断更新，原视频声音会继续播放。",
        "这是第二条字幕，用来测试两行显示和句子确认。",
        "设置自己的阿里云百炼 API Key 后，就可以翻译真实的日语或英语视频。"
      ];
      let index = 0;
      this.clearDemoTimer();
      this.demoTimer = setInterval(() => {
        const tabId = this.sessionState.getSnapshot().activeTabId;
        if (tabId === undefined || this.contentScriptController === undefined) {
          return;
        }

        const text = samples[index % samples.length];
        index += 1;
        void this.contentScriptController
          .forwardTranscriptDelta(tabId, {
            type: "TRANSCRIPT_DELTA",
            transcriptType: "translation",
            delta: text,
            final: true,
            timestampMs: Date.now()
          })
          .catch(() => undefined);
      }, 1800);
    } catch (error) {
      if (isSessionAlreadyRunning(error)) {
        await this.publishSnapshot(this.sessionState.getSnapshot());
        return;
      }
      await this.cleanupActiveSession("error");
      const [errorCode, errorMessage] = normalizeSessionError(error);
      await this.publishSnapshot(this.sessionState.setError(errorCode, errorMessage));
    }
  }

  async stopTranslation(_message: PopupStopMessage): Promise<void> {
    this.clearOffscreenWatchdog();
    await this.publishSnapshot(this.sessionState.setStatus("stopping"));
    await this.requestOffscreenStop("user");
  }

  async stopBecauseTabClosed(): Promise<void> {
    this.clearOffscreenWatchdog();
    await this.publishSnapshot(this.sessionState.setStatus("stopping"));
    await this.requestOffscreenStop("tab_closed");
  }

  async stopBecauseTabNavigated(): Promise<void> {
    this.clearOffscreenWatchdog();
    await this.publishSnapshot(this.sessionState.setStatus("stopping"));
    await this.requestOffscreenStop("tab_closed");
  }

  async updateVolume(message: VolumeUpdateMessage): Promise<void> {
    await this.offscreenController?.sendVolumeUpdate(message).catch(() => undefined);
  }

  async forwardTranscriptDelta(message: TranscriptDeltaMessage): Promise<void> {
    const activeTabId = this.sessionState.getSnapshot().activeTabId;

    if (activeTabId === undefined) {
      return;
    }

    await this.contentScriptController?.forwardTranscriptDelta(activeTabId, message).catch(() => undefined);
  }

  getCurrentStatus(): StatusMessage {
    return this.toStatusMessage(this.sessionState.getSnapshot());
  }

  async getCurrentTabSupport(): Promise<{ supported: boolean }> {
    try {
      if (this.tabCaptureController === undefined || this.contentScriptController === undefined) {
        return { supported: false };
      }

      const activeTab = await this.tabCaptureController.getActiveTab();
      if (activeTab.id === undefined) {
        return { supported: false };
      }

      return { supported: await this.contentScriptController.hasVideoElement(activeTab.id) };
    } catch {
      return { supported: false };
    }
  }

  watchForOffscreenRecovery(): void {
    if (this.sessionKind !== "demo") {
      this.armOffscreenWatchdog();
    }
  }

  async handleOffscreenHeartbeat(): Promise<void> {
    if (this.sessionKind !== "demo") {
      this.armOffscreenWatchdog();
    }
  }

  async handleOffscreenStatus(message: StatusMessage): Promise<void> {
    const currentSnapshot = this.sessionState.getSnapshot();

    if (OFFSCREEN_ACTIVE_STATUSES.has(message.status)) {
      this.armOffscreenWatchdog();
    }

    if (
      currentSnapshot.status === "error" &&
      (message.status === "stopping" || message.status === "stopped")
    ) {
      return;
    }

    if (message.status === "connected") {
      this.usageController?.start(this.activeProvider);
      await this.publishSnapshot(this.sessionState.setConnected());
      return;
    }

    if (message.status === "error") {
      this.clearStopFallbackTimer();
      await this.cleanupActiveSession("error");
      await this.publishSnapshot(
        this.sessionState.setError(message.errorCode ?? "UNKNOWN_ERROR", message.errorMessage)
      );
      return;
    }

    if (message.status === "stopped") {
      this.clearStopFallbackTimer();
      if (currentSnapshot.status !== "stopping" && currentSnapshot.status !== "idle" && currentSnapshot.status !== "stopped") {
        await this.cleanupActiveSession("error");
        await this.publishSnapshot(
          this.sessionState.setError(
            "UNKNOWN_ERROR",
            "后台音频处理页面在翻译过程中意外停止。"
          )
        );
        return;
      }

      await this.cleanupActiveSession("user");
      await this.publishSnapshot(this.sessionState.reset("stopped"));
      return;
    }

    await this.publishSnapshot(
      this.sessionState.setStatus(message.status, {
        errorCode: message.errorCode,
        errorMessage: message.errorMessage
      })
    );
  }

  private async publishSnapshot(snapshot: SessionSnapshot): Promise<void> {
    const message = this.toStatusMessage(snapshot);

    await this.publishStatus(message);

    if (snapshot.activeTabId !== undefined) {
      await this.contentScriptController?.forwardStatus(snapshot.activeTabId, message).catch(() => undefined);
    }
  }

  private toStatusMessage(snapshot: SessionSnapshot): StatusMessage {
    return {
      type: "SESSION_STATUS",
      status: snapshot.status,
      errorCode: snapshot.errorCode,
      errorMessage:
        snapshot.errorCode === undefined
          ? snapshot.errorMessage
          : getUserFacingErrorMessage(snapshot.errorCode, snapshot.errorMessage)
    };
  }

  private async cleanupActiveSession(reason: "user" | "tab_closed" | "error"): Promise<void> {
    this.clearDemoTimer();
    this.clearStopFallbackTimer();
    this.clearOffscreenWatchdog();
    const activeTabId = this.sessionState.getSnapshot().activeTabId;

    this.usageController?.stop();

    if (activeTabId !== undefined) {
      await this.contentScriptController?.removeOverlay(activeTabId).catch(() => undefined);
    }

    await this.offscreenController?.closeDocument?.().catch(() => undefined);
    this.sessionKind = undefined;
  }

  private clearDemoTimer(): void {
    if (this.demoTimer !== undefined) {
      clearInterval(this.demoTimer);
      this.demoTimer = undefined;
    }
  }

  private async startOffscreenSession(
    message: Extract<ExtensionMessage, { type: "OFFSCREEN_START" }>
  ): Promise<void> {
    await this.offscreenController!.sendStart(message);
    this.armOffscreenWatchdog();
  }

  private armOffscreenWatchdog(): void {
    const status = this.sessionState.getSnapshot().status;

    if (!OFFSCREEN_ACTIVE_STATUSES.has(status)) {
      return;
    }

    this.clearOffscreenWatchdog();
    this.offscreenWatchdogTimer = setTimeout(() => {
      void this.handleOffscreenHeartbeatTimeout();
    }, OFFSCREEN_HEARTBEAT_TIMEOUT_MS);
  }

  private async handleOffscreenHeartbeatTimeout(): Promise<void> {
    this.offscreenWatchdogTimer = undefined;

    if (!OFFSCREEN_ACTIVE_STATUSES.has(this.sessionState.getSnapshot().status)) {
      return;
    }

    await this.cleanupActiveSession("error");
    await this.publishSnapshot(
      this.sessionState.setError("OFFSCREEN_CREATE_FAILED", "后台音频处理页面意外退出或失去响应。")
    );
  }

  private clearOffscreenWatchdog(): void {
    if (this.offscreenWatchdogTimer !== undefined) {
      clearTimeout(this.offscreenWatchdogTimer);
      this.offscreenWatchdogTimer = undefined;
    }
  }

  private async requestOffscreenStop(reason: "user" | "tab_closed"): Promise<void> {
    if (this.sessionKind === "demo" || this.offscreenController === undefined) {
      await this.cleanupActiveSession(reason);
      await this.publishSnapshot(this.sessionState.reset("stopped"));
      return;
    }

    try {
      await this.offscreenController.sendStop(reason);
      this.scheduleStopFallback();
    } catch {
      await this.cleanupActiveSession(reason);
      await this.publishSnapshot(this.sessionState.reset("stopped"));
    }
  }

  private scheduleStopFallback(): void {
    this.clearStopFallbackTimer();
    this.stopFallbackTimer = setTimeout(() => {
      void this.forceStopAfterTimeout();
    }, 4_000);
  }

  private async forceStopAfterTimeout(): Promise<void> {
    this.stopFallbackTimer = undefined;

    if (this.sessionState.getSnapshot().status !== "stopping") {
      return;
    }

    await this.cleanupActiveSession("user");
    await this.publishSnapshot(this.sessionState.reset("stopped"));
  }

  private clearStopFallbackTimer(): void {
    if (this.stopFallbackTimer !== undefined) {
      clearTimeout(this.stopFallbackTimer);
      this.stopFallbackTimer = undefined;
    }
  }
}

function isSessionAlreadyRunning(error: unknown): error is ExtensionError {
  return error instanceof ExtensionError && error.code === "SESSION_ALREADY_RUNNING";
}

function normalizeSessionError(error: unknown): [ErrorCode, string | undefined] {
  if (error instanceof ExtensionError) {
    return [error.code, redactError(error)];
  }

  if (error instanceof Error) {
    return ["UNKNOWN_ERROR", redactError(error)];
  }

  return ["UNKNOWN_ERROR", undefined];
}
