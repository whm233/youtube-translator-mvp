import { redactSecret } from "../../security/redaction";
import type { ErrorCode } from "./errors";

export const USER_FACING_ERROR_MESSAGES: Record<ErrorCode, string> = {
  API_KEY_MISSING: "尚未设置阿里云百炼 API Key，请先打开“设置 API Key”。",
  API_KEY_LOCKED: "API Key 当前不可用，请重新在设置页保存。",
  API_KEY_DECRYPT_FAILED: "无法读取 API Key，请重新在设置页保存。",
  CLIENT_SECRET_FAILED: "无法创建实时翻译会话，请检查阿里云 API Key、余额、模型权限和 WebRTC 权限。",
  TAB_CAPTURE_FAILED: "无法获取当前网页的声音。请从正在播放视频的普通网页标签页重新开始。",
  NO_AUDIO_TRACK: "当前标签页没有可用的音频轨道。",
  OFFSCREEN_CREATE_FAILED: "无法创建后台音频处理页面。",
  WEBRTC_FAILED: "无法建立实时翻译连接。",
  SDP_OFFER_FAILED: "无法准备实时翻译连接。",
  REMOTE_AUDIO_FAILED: "无法接收翻译音频流。",
  DATA_CHANNEL_FAILED: "无法接收实时字幕事件。",
  CONTENT_SCRIPT_FAILED: "无法在当前页面显示字幕；请打开普通网页或 YouTube 视频后重试。",
  AUTOPLAY_BLOCKED: "浏览器阻止了自动播放。",
  PERMISSION_FAILED: "扩展没有获得所需权限。",
  UNSUPPORTED_BROWSER: "当前浏览器或 Chrome 版本不受支持。",
  SESSION_ALREADY_RUNNING: "当前标签页已有翻译会话正在运行。",
  UNKNOWN_ERROR: "发生未知错误。"
};

export function getUserFacingErrorMessage(code: ErrorCode, detail?: string): string {
  const baseMessage = USER_FACING_ERROR_MESSAGES[code];

  if (detail === undefined || detail.trim() === "") {
    return baseMessage;
  }

  return `${baseMessage} 详情：${redactSecret(detail)}`;
}
