# 耳译字幕安全说明

## 设计边界

这是本地 Chrome 扩展的 OpenAI BYOK MVP，不提供后端、账号、支付、订阅、分析、遥测，也不保存音频或字幕文本。浏览器端保存 API Key 无法达到服务端密钥托管的安全级别；只应在你信任的本机 Chrome profile 中使用。

## API Key 流程

```text
设置页 → chrome.storage.session → Background Service Worker
  → OpenAI client secret endpoint
  → 短期 client secret → Offscreen WebRTC
```

- 原始 OpenAI API Key 只保存到 `chrome.storage.session`，关闭浏览器后自动清除。
- 原始 Key 不会进入项目文件、网页 DOM、Content Script、Offscreen Document 或普通日志。
- Background 用原始 Key 创建短期 client secret；Offscreen 仅接收该临时 secret。
- Key 删除操作会删除 session key，同时清除旧版本留下的本地加密记录。

## 页面隔离与消息

- Content Script 仅创建 Shadow DOM 字幕层。
- Content Script 不读取 Chrome 存储、不发网络请求、不持有 Key 或音频流。
- 字幕使用 `textContent`，不使用 HTML 字符串注入。
- 消息路由验证 Offscreen 发送方，错误字符串会清理 `sk-`、`ek_`、Bearer token 和常见 token 字段。

## 权限与网络

`manifest.json` 仅使用：

```json
["storage", "activeTab", "scripting", "tabCapture", "offscreen"]
```

网络权限和 CSP 仅允许 `https://api.openai.com/*`。不申请 `<all_urls>`、`tabs`、`cookies`、`history`、`webRequest`、`debugger` 或 `unlimitedStorage`。

## 音频与会话清理

- 捕获标签页后，AudioContext 重新把原视频声音送往本地扬声器。
- Stop、标签关闭、导航或错误会关闭 WebRTC/Data Channel、AudioContext 和 MediaStream，并移除字幕层。
- Offscreen 心跳丢失会触发超时清理，避免后台异常退出后残留会话。

## 使用建议

- 为本插件使用单独的 OpenAI Project/API Key，并设置预算或使用上限。
- 不要在机密会议、未授权课程或不允许第三方处理音频的场景中使用。
- 不要把 API Key、client secret、请求头、私密视频内容或字幕截图提交到代码仓库。
