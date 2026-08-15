import type { ErrorCode } from "../lib/errors/errors";
import { getUserFacingErrorMessage } from "../lib/errors/userFacingMessages";
import type { SessionStatus } from "../types/messages";

export const STATUS_LABELS: Record<SessionStatus, string> = {
  idle: "待机中",
  preparing: "准备中",
  capturing: "正在获取网页声音",
  connecting: "正在连接翻译服务",
  connected: "实时翻译中",
  stopping: "正在停止",
  stopped: "已停止",
  error: "出错了"
};

export function getStatusDetail(
  status: SessionStatus,
  errorCode?: ErrorCode,
  errorMessage?: string
): string {
  if (status === "error") {
    return errorMessage ?? getUserFacingErrorMessage(errorCode ?? "UNKNOWN_ERROR");
  }

  return "点击开始后，插件会把当前视频中的日语或英语实时翻译成中文字幕。";
}
