import { ChromeKeyVault, type KeyVault } from "../security/keyVault";

export class AlibabaQwenApiKeyService {
  constructor(
    private readonly keyVault: Pick<KeyVault, "getApiKeyForTrustedContext"> = new ChromeKeyVault(
      chrome.storage.local,
      chrome.storage.session,
      "qwen"
    )
  ) {}

  async getApiKey(): Promise<string> {
    return this.keyVault.getApiKeyForTrustedContext();
  }
}
