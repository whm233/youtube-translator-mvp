import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { DEFAULT_USER_SETTINGS, loadUserSettings, saveUserSettings } from "../lib/storage/settingsStorage";
import { ChromeKeyVault } from "../security/keyVault";
import type { UserSettings } from "../types/settings";
import { ApiKeySetup } from "./components/ApiKeySetup";
import { PrivacyNotice } from "./components/PrivacyNotice";
import { ErrorBoundary } from "../ui/ErrorBoundary";
import "./options.css";

function OptionsApp() {
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_USER_SETTINGS);
  const [keyStatus, setKeyStatus] = useState("检查中");
  const [settingsMessage, setSettingsMessage] = useState("正在读取设置。");
  const keyVault = createKeyVault();

  useEffect(() => {
    if (keyVault === undefined) {
      setKeyStatus("请从 Chrome 扩展设置页打开");
      setSettingsMessage("当前页面不是扩展设置页。");
      return;
    }
    void loadInitialState(setSettings, setKeyStatus, setSettingsMessage);
  }, []);

  async function handleKeyChanged(): Promise<void> {
    if (keyVault === undefined) return;
    await refreshKeyStatus(keyVault, setKeyStatus);
  }

  return (
    <main className="options-shell">
      <section className="hero">
        <p className="eyebrow">耳译字幕 MVP</p>
        <h1>实时语音翻译设置</h1>
        <p>首版支持 YouTube 和普通网页视频：直接听取日语或英语，实时显示中文字幕。</p>
      </section>

      <section className="status-strip" aria-label="key status">
        <strong>API Key</strong>
        <span>{keyStatus}</span>
        <strong>设置</strong>
        <span>{settingsMessage}</span>
      </section>

      {keyVault === undefined ? (
        <section className="panel">
          <h2>请从 Chrome 扩展设置页打开</h2>
          <p className="muted">API Key 只会保存到当前浏览器会话，不会写入项目文件。</p>
        </section>
      ) : (
        <ApiKeySetup keyVault={keyVault} onKeyChanged={handleKeyChanged} />
      )}

      <section className="panel">
        <h2>当前版本</h2>
        <p className="muted">翻译方向：日语 / 英语 → 中文</p>
        <p className="muted">输出：视频底部悬浮中文字幕</p>
        <p className="muted">原声音：继续播放，不播放中文译音</p>
        <p className="muted">没有 API Key 时，可以在插件 Popup 使用演示模式。</p>
      </section>

      <PrivacyNotice />
    </main>
  );
}

function createKeyVault(): ChromeKeyVault | undefined {
  if (typeof chrome === "undefined" || chrome.storage === undefined) return undefined;
  return new ChromeKeyVault(chrome.storage.local, chrome.storage.session, "qwen");
}

async function loadInitialState(
  setSettings: (settings: UserSettings) => void,
  setKeyStatus: (status: string) => void,
  setSettingsMessage: (message: string) => void
): Promise<void> {
  try {
    const keyVault = createKeyVault();
    if (keyVault === undefined) return;
    await keyVault.setMode("session_only");
    const loaded = await loadUserSettings();
    const normalized = { ...loaded, serviceMode: "byok" as const, translationProvider: "qwen" as const, defaultTargetLanguage: "zh" as const, keyStorageMode: "session_only" as const };
    await saveUserSettings(normalized);
    setSettings(normalized);
    setSettingsMessage("已加载；Key 只保存在当前会话。");
    await refreshKeyStatus(keyVault, setKeyStatus);
  } catch {
    setSettingsMessage("设置读取失败。");
    setKeyStatus("无法确认");
  }
}

async function refreshKeyStatus(keyVault: ChromeKeyVault, setKeyStatus: (status: string) => void): Promise<void> {
  const availability = await keyVault.getKeyAvailability();
  setKeyStatus(availability === "available" ? "已设置（会话内）" : "未设置");
}

const rootElement = document.getElementById("root");
if (rootElement === null) throw new Error("Options root element was not found.");

createRoot(rootElement).render(
  <StrictMode>
    <ErrorBoundary title="无法显示设置页">
      <OptionsApp />
    </ErrorBoundary>
  </StrictMode>
);
