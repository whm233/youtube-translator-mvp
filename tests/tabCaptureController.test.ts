import { describe, expect, it, vi } from "vitest";
import { TabCaptureController } from "../src/background/tabCaptureController";
import { captureCurrentTabAudio } from "../src/popup/tabCapture";

describe("TabCaptureController", () => {
  it("returns active tab stream info", async () => {
    const tabsApi = {
      query: vi.fn(async () => [{ id: 42 }])
    };
    const tabCaptureApi = {
      getMediaStreamId: vi.fn(async () => "stream-id")
    };
    const controller = new TabCaptureController(tabsApi, tabCaptureApi);

    await expect(controller.getActiveTabAudioStream()).resolves.toEqual({
      tabId: 42,
      streamId: "stream-id"
    });
    expect(tabCaptureApi.getMediaStreamId).toHaveBeenCalledWith({ targetTabId: 42 });
  });

  it("fails when there is no active tab", async () => {
    const controller = new TabCaptureController(
      {
        query: vi.fn(async () => [])
      },
      {
        getMediaStreamId: vi.fn(async () => "stream-id")
      }
    );

    await expect(controller.getActiveTabAudioStream()).rejects.toMatchObject({
      code: "TAB_CAPTURE_FAILED"
    });
  });
});


describe("captureCurrentTabAudio", () => {
  it("requests the stream from the popup's active-tab click path", async () => {
    const tabsApi = { query: vi.fn(async () => [{ id: 42 }]) };
    const tabCaptureApi = { getMediaStreamId: vi.fn(async () => "popup-stream-id") };

    await expect(captureCurrentTabAudio(tabsApi, tabCaptureApi)).resolves.toEqual({
      tabId: 42,
      streamId: "popup-stream-id"
    });
    expect(tabsApi.query).toHaveBeenCalledWith({ active: true, currentWindow: true });
    expect(tabCaptureApi.getMediaStreamId).toHaveBeenCalledWith({ targetTabId: 42 });
  });

  it("turns Chrome capture failures into a safe user-facing error", async () => {
    await expect(
      captureCurrentTabAudio(
        { query: vi.fn(async () => [{ id: 42 }]) },
        { getMediaStreamId: vi.fn(async () => { throw new Error("permission denied"); }) }
      )
    ).rejects.toMatchObject({
      code: "TAB_CAPTURE_FAILED",
      message: expect.stringContaining("Could not capture active tab audio")
    });
  });
});
