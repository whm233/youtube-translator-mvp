import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { DEFAULT_USER_SETTINGS, loadUserSettings } from "../lib/storage/settingsStorage";
import { ChromeKeyVault, type KeyAvailability } from "../security/keyVault";
import type { UserSettings } from "../types/settings";
import type { ExtensionMessage, SessionStatus } from "../types/messages";
import { createPopupStartMessage } from "./startMessage";
import { captureCurrentTabAudio } from "./tabCapture";
import { ExtensionError } from "../lib/errors/errors";
import { getUserFacingErrorMessage } from "../lib/errors/userFacingMessages";
import { StartStopButton } from "./components/StartStopButton";
import { StatusPanel } from "./components/StatusPanel";
import { ErrorBoundary } from "../ui/ErrorBoundary";
import "./popup.css";

type TabSupportState = "checking" | "supported" | "unsupported";

function PopupApp() {
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_USER_SETTINGS);
  const [keyAvailability, setKeyAvailability] = useState<KeyAvailability>("missing");
  const [status, setStatus] = useState<SessionStatus>("idle");
  const [tabSupport, setTabSupport] = useState<TabSupportState>("checking");
  const [errorMessage, setErrorMessage] = useState<string | undefined>();

  useEffect(() => {
    if (typeof chrome === "undefined" || chrome.storage === undefined) {
      setErrorMessage("请从 Chrome 扩展图标打开此窗口。");
      return;
    }
    void refreshPopupState(
      setSettings,
      setKeyAvailability,
      setStatus,
      setTabSupport,
      setErrorMessage
    );
  }, []);

  useEffect(() => {
    if (typeof chrome === "undefined" || chrome.runtime?.onMessage === undefined) {
      return;
    }
    const listener = (message: unknown) => {
      if (!isRecord(message) || typeof message.type !== "string") return false;
      if (message.type === "SESSION_STATUS" && isSessionStatus(message.status)) {
        setStatus(message.status);
        setErrorMessage(typeof message.errorMessage === "string" ? message.errorMessage : undefined);
      }
      return false;
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, []);

  const isActive = ["preparing", "capturing", "connecting", "connected", "stopping"].includes(status);
  const isExtensionPage = typeof chrome !== "undefined" && chrome.runtime !== undefined;
  const isSupportedPage = tabSupport === "supported";
  const canStart = isExtensionPage && keyAvailability === "available" && isSupportedPage && !isActive;
  const canDemo = isExtensionPage && isSupportedPage && !isActive;

  async function startTranslation(): Promise<void> {
    setStatus("preparing");
    setErrorMessage(undefined);
    try {
      // Request the stream ID directly from the action popup while the click
      // gesture is still active. The service worker may lose that gesture.
      const capture = await captureCurrentTabAudio();
      await sendExtensionMessage({
        ...createPopupStartMessage(settings),
        capture
      });
    } catch (error) {
      setStatus("error");
      setErrorMessage(toPopupErrorMessage(error));
    }
  }

  async function startDemo(): Promise<void> {
    setStatus("preparing");
    setErrorMessage(undefined);
    try {
      await sendExtensionMessage({ type: "POPUP_START_DEMO" });
    } catch {
      setStatus("error");
      setErrorMessage("无法启动演示模式，请刷新当前网页后重试。");
    }
  }

  async function stopTranslation(): Promise<void> {
    setStatus("stopping");
    setErrorMessage(undefined);
    await sendExtensionMessage({ type: "POPUP_STOP_TRANSLATION", reason: "user" }).catch(() => {
      setStatus("error");
      setErrorMessage("停止翻译失败。");
    });
  }

  return (
    <main className="popup-shell">
      <header>
        <p className="eyebrow">实时语音翻译</p>
        <h1>耳译字幕</h1>
        <p className="muted">听懂 YouTube 和网页视频中的日语、英语。</p>
      </header>

      <StatusPanel status={status} errorMessage={errorMessage} />

      <section className={`control-card tab-support tab-support-${tabSupport}`}>
        <strong>当前标签页</strong>
        <p className="muted">
          {tabSupport === "checking"
            ? "正在检查视频支持情况…"
            : tabSupport === "supported"
              ? "已检测到网页视频，可以开始翻译。"
              : "未检测到可支持的视频；请打开 YouTube 或普通网页视频后再试。"}
        </p>
      </section>

      <section className="control-card intro-card">
        <strong>日语 / 英语 → 中文字幕</strong>
        <p className="muted">插件直接捕获网页声音，不读取视频已有字幕。</p>
        <p className="muted">原声音会继续播放，本版本只显示中文翻译字幕。</p>
      </section>

      <StartStopButton
        status={status}
        disabled={!canStart}
        onStart={() => void startTranslation()}
        onStop={() => void stopTranslation()}
      />

      <button
        type="button"
        className="secondary-button"
        disabled={!canDemo}
        onClick={() => void startDemo()}
      >
        演示模式（无需 API Key）
      </button>

      {keyAvailability !== "available" ? (
        <section className="control-card warning-card">
          <strong>还没有 API Key</strong>
          <p className="muted">先用演示模式体验字幕；真实翻译需要在设置页输入阿里云百炼 API Key。</p>
        </section>
      ) : null}

      <button type="button" className="secondary-button" onClick={() => openOptionsPage()}>
        设置 API Key
      </button>
    </main>
  );
}

function toPopupErrorMessage(error: unknown): string {
  if (error instanceof ExtensionError) {
    return getUserFacingErrorMessage(error.code, error.message);
  }

  return "无法启动翻译会话，请检查扩展权限并确认视频正在播放。";
}

function createKeyVault(): ChromeKeyVault | undefined {
  if (typeof chrome === "undefined" || chrome.storage === undefined) return undefined;
  return new ChromeKeyVault(chrome.storage.local, chrome.storage.session, "qwen");
}

async function refreshPopupState(
  setSettings: (settings: UserSettings) => void,
  setKeyAvailability: (availability: KeyAvailability) => void,
  setStatus: (status: SessionStatus) => void,
  setTabSupport: (support: TabSupportState) => void,
  setErrorMessage: (message: string | undefined) => void
): Promise<void> {
  const loadedSettings = await loadUserSettings();
  const keyVault = createKeyVault();
  if (keyVault === undefined) return;
  const [availability, current, support] = await Promise.all([
    keyVault.getKeyAvailability(),
    sendExtensionMessage<RouteResult>({ type: "POPUP_GET_STATUS" }).catch(() => undefined),
    sendExtensionMessage<RouteResult>({ type: "POPUP_GET_TAB_SUPPORT" }).catch(() => undefined)
  ]);
  setSettings({ ...loadedSettings, translationProvider: "qwen", serviceMode: "byok", defaultTargetLanguage: "zh" });
  setKeyAvailability(availability);
  setTabSupport(support?.tabSupport?.supported === true ? "supported" : "unsupported");
  if (current?.statusMessage !== undefined) {
    setStatus(current.statusMessage.status);
    setErrorMessage(current.statusMessage.errorMessage);
  }
}

async function sendExtensionMessage<T = unknown>(message: ExtensionMessage): Promise<T> {
  if (typeof chrome === "undefined" || chrome.runtime === undefined) {
    throw new Error("Chrome runtime is unavailable.");
  }
  return chrome.runtime.sendMessage(message) as Promise<T>;
}

function openOptionsPage(): void {
  if (typeof chrome !== "undefined" && chrome.runtime?.openOptionsPage !== undefined) {
    void chrome.runtime.openOptionsPage();
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isSessionStatus(value: unknown): value is SessionStatus {
  return ["idle", "preparing", "capturing", "connecting", "connected", "stopping", "stopped", "error"].includes(value as string);
}

type RouteResult = {
  ok: boolean;
  statusMessage?: Extract<ExtensionMessage, { type: "SESSION_STATUS" }>;
  tabSupport?: { supported: boolean };
};

const rootElement = document.getElementById("root");
if (rootElement === null) throw new Error("Popup root element was not found.");

createRoot(rootElement).render(
  <StrictMode>
    <ErrorBoundary title="无法显示插件窗口">
      <PopupApp />
    </ErrorBoundary>
  </StrictMode>
);
