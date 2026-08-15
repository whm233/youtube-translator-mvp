# 当前实现状态

更新日期：2026-08-12

## 成品范围

“耳译字幕”是一个本地加载的 Chrome MV3 插件：捕获当前网页视频声音，将日语或英语实时翻译成中文字幕。当前公开流程是阿里云 Qwen BYOK MVP，不带账户、后端、支付、订阅、分析或音频 / 字幕存储。

## 实现架构

```mermaid
flowchart LR
  Popup["Popup：检测、开始、停止、演示"]
  Options["设置：阿里云百炼 API Key"]
  Background["Service Worker：密钥、会话、心跳"]
  Offscreen["Offscreen：音频流、WebRTC"]
  Content["Content Script：Shadow DOM 字幕"]
  Qwen["阿里云 Qwen 实时翻译"]

  Popup --> Background
  Options --> Background
  Background --> Offscreen
  Offscreen --> Qwen
  Offscreen --> Background
  Background --> Content
```

- 标准百炼 API Key 只从 session storage 读取，并在受信任扩展上下文中使用。
- 标签页 `streamId` 在 Popup 的用户点击动作中申请，再交给 Service Worker / Offscreen，避免 Chrome 丢失 tabCapture 用户手势。
- Offscreen 通过 Qwen WebRTC SDP 接口建立会话；远端音频不会播放。
- `TranslationProvider` 接口隔离翻译连接和字幕消息，公开 MVP 默认实现为 Qwen；原有 OpenAI / Soniox 适配代码仍保留以便后续替换。
- Offscreen 成功启动后每两秒发送心跳，Service Worker 十秒未收到心跳即清理并报错。

## 已验证

- `npm run typecheck`：通过。
- `npm test`：30 个测试文件、138 个测试通过。
- `npm run build`：通过，产物位于 `dist/`。
- `dist/manifest.json` 应包含 Qwen `maas.aliyuncs.com` 网络权限，不包含 `<all_urls>`。

## 尚需真实环境验证

项目没有也不会包含 API Key，因此无法在源码环境内执行实际 Qwen 音频调用。使用者在 Chrome 设置页输入自己的百炼 Key 后，可按 [MANUAL_QA.md](./MANUAL_QA.md) 验证。演示模式无需 API Key，已用于验证字幕 UI 和会话流程。

如果账号尚未开通 Qwen 实时 / WebRTC 权限，真实会话可能返回 401、403、CORS 或 SDP 错误；这属于账号或服务端接入条件，不会通过日志输出 Key。
