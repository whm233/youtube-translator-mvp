import { ExtensionError } from "../lib/errors/errors";

export type PopupCapturedTabAudio = {
  tabId: number;
  streamId: string;
};

type TabsApi = {
  query(queryInfo: chrome.tabs.QueryInfo): Promise<Array<{ id?: number }>>;
};

type TabCaptureApi = {
  getMediaStreamId(options: { targetTabId: number }): Promise<string>;
};

/**
 * Must run from the action popup click path. Chrome uses that invocation to
 * authorize tabCapture for the currently active tab.
 */
export async function captureCurrentTabAudio(
  tabsApi: TabsApi = chrome.tabs as unknown as TabsApi,
  tabCaptureApi: TabCaptureApi = chrome.tabCapture as unknown as TabCaptureApi
): Promise<PopupCapturedTabAudio> {
  const [activeTab] = await tabsApi.query({ active: true, currentWindow: true });

  if (activeTab?.id === undefined) {
    throw new ExtensionError("TAB_CAPTURE_FAILED", "No active tab found.");
  }

  try {
    const streamId = await tabCaptureApi.getMediaStreamId({ targetTabId: activeTab.id });

    if (streamId.trim() === "") {
      throw new ExtensionError("TAB_CAPTURE_FAILED", "Chrome returned an empty stream ID.");
    }

    return { tabId: activeTab.id, streamId };
  } catch (error) {
    if (error instanceof ExtensionError) {
      throw error;
    }

    throw new ExtensionError(
      "TAB_CAPTURE_FAILED",
      "Could not capture active tab audio. Make sure the video is playing and retry from the video tab."
    );
  }
}
