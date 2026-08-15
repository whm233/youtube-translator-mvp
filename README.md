# 耳译字幕：YouTube 实时语音翻译字幕 MVP

这是一个 Chrome Manifest V3 浏览器插件 MVP：捕获当前网页视频的声音，把日语或英语实时翻译成中文，并在视频底部显示最多两行中文字幕。原视频声音继续播放，不读取网页已有字幕，也不播放中文语音。

当前公开流程使用阿里云百炼 Qwen 实时翻译，默认模型为 `qwen3.5-livetranslate-flash-realtime`。用户自行输入百炼 API Key（BYOK）；Key 只保存到 `chrome.storage.session`，关闭浏览器后自动清除，API 费用由使用者承担。

## 当前功能

- YouTube 和普通网页视频的标签页音频捕获
- 日语 / 英语自动识别并翻译成中文
- 视频底部浮动字幕，支持实时增量和最终句确认
- 一次只翻译一个标签页
- 没有 API Key 时可以使用演示模式
- 停止、刷新、跳转或关闭标签页时清理字幕和音频会话

插件使用 Qwen 的 WebRTC 实时接口：你给出的 WebSocket 接口适合后端程序，浏览器原生 WebSocket 不能安全地设置 `Authorization` 请求头，因此扩展使用同一模型和业务空间的 WebRTC SDP 接口，把 API Key 留在扩展受信任上下文中。详细能力以[阿里云 Qwen 实时翻译文档](https://help.aliyun.com/zh/model-studio/qwen3-5-livetranslate-flash-realtime)和[实时 API 总览](https://help.aliyun.com/zh/model-studio/realtime-api-overview)为准。

## 使用方法

1. 在 F 盘项目目录 `F:\AI\youtube-translator-mvp` 执行 `npm run build`。
2. 打开 Chrome 的 `chrome://extensions`，开启“开发者模式”。
3. 点击“加载已解压的扩展程序”，选择项目的 `dist` 文件夹。
4. 打开 YouTube 视频，点击插件图标；没有 Key 时点“演示模式”。
5. 要真实翻译，进入“设置 API Key”，输入自己的阿里云百炼 API Key 并保存，然后回到视频页点击“开始翻译”。
6. 不用时点击“停止翻译”。

首版只针对桌面 Chrome/Chromium。麦克风、桌面应用音频、录音、说话人分离、中文语音和后端收费系统暂不包含。

## 安全边界

- API 请求直接发往阿里云百炼，没有项目后端、账号、支付或订阅。
- API Key 不写入项目文件、网页 DOM、字幕内容或普通日志。
- 浏览器端保存长期 API Key 的安全性低于后端短期令牌方案，不要在未经许可的机密会议中使用。
- 音频和翻译文本不由本插件保存。

## 开发

```bash
npm install
npm run typecheck
npm test
npm run build
```

构建产物在 `dist/`，可直接加载到 Chrome。自动测试覆盖 Qwen 事件解析、SDP 请求、消息路由、字幕增量 / 确认、停止清理、错误脱敏和演示模式。

## 排错

- 必须从当前视频所在标签页打开插件，并在视频正在播放时点击“开始翻译”；插件会在 Popup 的点击路径中立即申请标签页音频权限。
- 如果仍提示无法获取网页声音：先重新加载扩展，再刷新视频页，确认视频正在播放且不是 `chrome://`、Chrome 网上应用店或其他受限页面，然后从该视频标签页重新点击插件图标。
- 如果 Qwen 连接失败，检查百炼 API Key、余额、模型权限、WebRTC 权限和网络代理设置。
- 某些账号或地域可能需要先开通实时 / WebRTC 能力；如果返回 401、403 或 CORS 错误，先确认业务空间和模型权限，再考虑用本地小型中转服务承接 WebSocket。
- 类似 `*zhihu.com;localhost;127.*` 的内容只是“不走代理 / 直连列表”，不是代理服务器地址；代理配置需要填写真实的代理地址。
