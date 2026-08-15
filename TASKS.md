# 耳译字幕 MVP 交付清单

## 已完成

- [x] Chrome Manifest V3、Vite、React、TypeScript、Service Worker 和 Offscreen 架构。
- [x] `tabCapture` 获取当前网页标签页音频，并通过 AudioContext 恢复原视频声音。
- [x] 阿里云 Qwen `qwen3.5-livetranslate-flash-realtime` WebRTC 实时翻译链路。
- [x] Qwen 适配到统一翻译提供商边界，默认目标语言固定为中文。
- [x] 日语 / 英语自动识别，固定输出中文文本；不播放中文译音。
- [x] Shadow DOM 字幕浮层、两行限制、增量更新、句末确认、全屏重挂载。
- [x] Popup 当前视频检测、状态、开始 / 停止、API Key 入口和演示模式。
- [x] 设置页 session-only 百炼 API Key 保存和删除。
- [x] 停止、重复开始、标签关闭 / 跳转、Offscreen 心跳超时的资源清理。
- [x] 密钥错误脱敏、Qwen 网络权限和最小 Chrome 权限。
- [x] Qwen 事件解析、SDP 请求、消息路由、字幕生命周期和演示模式自动测试。
- [x] 类型检查和生产构建配置。

## 外部验收（需要使用者提供 Key）

- [ ] 在 Chrome 中加载 `dist/` 后，使用自己的有实时 / WebRTC 权限的百炼 Key 对真实 YouTube 日语或英语视频进行实网验证。

这不是未实现功能；由于项目不含 API Key，实网调用必须由持有 Key 的使用者执行。具体步骤见 [docs/MANUAL_QA.md](./docs/MANUAL_QA.md)。
