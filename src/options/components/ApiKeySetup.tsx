import { useState } from "react";
import { ExtensionError } from "../../lib/errors/errors";
import { getUserFacingErrorMessage } from "../../lib/errors/userFacingMessages";
import { createApiKeyHint } from "../../security/encryptedLocalKeyStore";
import { ChromeKeyVault } from "../../security/keyVault";
import { redactError } from "../../security/redaction";

type ApiKeySetupProps = {
  keyVault: ChromeKeyVault;
  onKeyChanged: () => Promise<void>;
};

export function ApiKeySetup({ keyVault, onKeyChanged }: ApiKeySetupProps) {
  const [apiKey, setApiKey] = useState("");
  const [keyHint, setKeyHint] = useState<string | undefined>();
  const [statusMessage, setStatusMessage] = useState("尚未保存 API Key。");
  const [errorMessage, setErrorMessage] = useState<string | undefined>();
  const [isBusy, setIsBusy] = useState(false);

  async function saveKey(): Promise<void> {
    setIsBusy(true);
    setErrorMessage(undefined);
    const trimmedApiKey = apiKey.trim();

    try {
      await keyVault.storeSessionKey(trimmedApiKey);
      setKeyHint(createApiKeyHint(trimmedApiKey));
      setApiKey("");
      setStatusMessage("API Key 已保存到当前浏览器会话，输入框已清空。");
      await onKeyChanged();
    } catch (error) {
      setErrorMessage(toUserFacingError(error));
    } finally {
      setIsBusy(false);
    }
  }

  async function deleteKey(): Promise<void> {
    setIsBusy(true);
    setErrorMessage(undefined);

    try {
      await keyVault.deleteKey();
      setApiKey("");
      setKeyHint(undefined);
      setStatusMessage("API Key 已删除。");
      await onKeyChanged();
    } catch (error) {
      setErrorMessage(toUserFacingError(error));
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <section className="panel">
      <div className="panel-heading">
        <p className="eyebrow">阿里云百炼</p>
        <h2>设置 API Key</h2>
        <p className="muted">Key 仅保存在当前浏览器会话；关闭浏览器后会自动清除。</p>
      </div>

      <label className="field">
        <span>阿里云百炼 API Key</span>
        <input
          type="password"
          autoComplete="off"
          value={apiKey}
          disabled={isBusy}
          placeholder="输入百炼 API Key"
          onChange={(event) => setApiKey(event.currentTarget.value)}
        />
      </label>

      <div className="button-row">
        <button type="button" disabled={isBusy || apiKey.trim() === ""} onClick={saveKey}>
          保存 Key
        </button>
        <button type="button" className="danger" disabled={isBusy} onClick={deleteKey}>
          删除 Key
        </button>
      </div>

      <p className="status-line">{keyHint === undefined ? statusMessage : `${statusMessage}（${keyHint}）`}</p>
      {errorMessage === undefined ? null : <p className="error-line">{errorMessage}</p>}
    </section>
  );
}

function toUserFacingError(error: unknown): string {
  if (error instanceof ExtensionError) {
    return getUserFacingErrorMessage(error.code, error.message);
  }

  return getUserFacingErrorMessage("UNKNOWN_ERROR", redactError(error));
}
