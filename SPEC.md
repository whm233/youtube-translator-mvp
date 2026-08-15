# 耳译字幕：YouTube 实时语音翻译字幕 MVP 规格

## 目标

桌面 Chrome/Chromium 插件直接捕获当前网页视频的声音，将自动识别到的日语或英语实时翻译为中文字幕。插件不读取网页已有字幕；原视频声音继续播放；不播放中文译音。

## 范围

- 支持 YouTube 和有 HTML5 `<video>` 的普通网页视频。
- 同一时间只运行一个标签页会话。
- 固定翻译方向：日语 / 英语自动识别 → 中文。
- 用户在设置页输入自己的阿里云百炼 API Key（BYOK）。
- Key 仅保存到 `chrome.storage.session`；关闭浏览器后清除。
- 没有 Key 时支持演示模式，验证字幕、消息和开始 / 停止流程。

不包含：账号、后端、支付、订阅、麦克风、桌面应用音频、录音、翻译历史、中文语音、Firefox 和移动端。

## 数据流

```text
Popup 开始
  → 检测当前页 HTML5 视频
  → chrome.tabCapture 获取当前标签页流 ID
  → Background 从 session storage 读取百炼 API Key
  → Offscreen 获取标签页音频、恢复原声音播放、建立 Qwen WebRTC 会话
  → Qwen Data Channel 推送中文文本增量
  → Background
  → Content Script 的 Shadow DOM 字幕层
```

当前业务空间为 `llm-zr6v053ukpck2eoy`，模型为 `qwen3.5-livetranslate-flash-realtime`。扩展使用同一模型的 WebRTC SDP 接口；用户提供的 WebSocket 示例保留为后端 / 中转服务参考。Offscreen 不播放远端翻译音频，只转发文本。

## 字幕规则

- Shadow DOM 隔离页面 CSS，且不拦截鼠标事件。
- 默认在视频播放器容器底部中央显示；全屏变化时重新挂载到全屏元素。
- 最多显示两行。
- 文本增量即时更新；最终事件会确认当前句。
- 即使服务仅提供增量，中文、日文或英文句末标点也会确认上一句，避免一整段不断累积。

## 安全边界

- 百炼 API Key 只在 Background / Offscreen 等受信任扩展上下文中出现。
- Content Script 只接收初始化、状态和字幕消息；不访问存储，也不发网络请求。
- 不保存音频、字幕或视频内容。
- 错误信息会脱敏 `sk-`、`Bearer` 等可能的密钥。

## 生命周期

- Stop 会先请求 Offscreen 关闭 WebRTC、Data Channel、AudioContext 和 MediaStream；收到停止状态后才关闭 Offscreen 文档。
- 如果停止状态没有及时返回，四秒兜底清理会关闭文档。
- 标签关闭或导航会触发停止。
- Offscreen 每两秒发送心跳；会话十秒未收到心跳时会清理并显示错误。

## 验收标准

- Popup 显示当前页是否检测到视频、状态、开始 / 停止、中文目标和 API Key 设置入口。
- 演示模式可独立运行，无 Key 时也显示动态中文字幕。
- 使用有效且有 Qwen 实时 / WebRTC 权限的百炼 Key 后，视频语音结束数秒内出现对应中文字幕。
- Stop、刷新、跳转、关闭标签页或 Offscreen 异常退出后无字幕残留、无活动会话。
