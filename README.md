# 耳译字幕

一个基于 Chrome Manifest V3 的实时翻译字幕扩展。它会捕获当前网页视频的标签页音频，把日语或英语实时翻译成中文，并在视频底部显示最多两行字幕。

当前版本是本地加载的 MVP，默认使用阿里云百炼 Qwen 实时翻译。项目采用 BYOK（Bring Your Own Key）模式：用户使用自己的 API Key，翻译费用由用户承担。

## 功能

- 支持 YouTube 和普通网页视频的标签页音频捕获
- 日语 / 英语自动识别并翻译成中文
- 视频底部浮动字幕，支持实时增量和最终句确认
- 原视频声音继续播放，不播放中文译音
- 无 API Key 时可使用演示模式
- 停止、刷新、跳转或关闭标签页时清理字幕和音频会话
- 一次只翻译一个标签页

## 快速开始

### 环境要求

- Chrome 或其他 Chromium 内核浏览器（Chrome 116+）
- Node.js 和 npm

### 安装与构建

```bash
git clone https://github.com/whm233/youtube-translator-mvp.git
cd youtube-translator-mvp
npm install
npm run build
```

### 在 Chrome 中加载

1. 打开 `chrome://extensions`。
2. 开启右上角的“开发者模式”。
3. 点击“加载已解压的扩展程序”。
4. 选择项目根目录下生成的 `dist/` 文件夹。
5. 打开一个正在播放的视频，点击浏览器工具栏中的“耳译字幕”图标。
6. 没有 API Key 时可以选择“演示模式”；要进行真实翻译，请继续配置 API Key。

## 配置真实翻译

1. 在阿里云百炼创建并准备自己的 API Key，并确认账号已开通 Qwen 实时 / WebRTC 能力。
2. 在扩展的设置页输入 API Key 并保存。
3. 回到视频所在的标签页，点击“开始翻译”。
4. 不使用时点击“停止翻译”。

不需要创建 `.env` 文件，也不要把 API Key 写入项目文件。默认的公开流程使用 Qwen 模型 `qwen3.5-livetranslate-flash-realtime`。

扩展使用 Qwen 的 WebRTC 实时接口。浏览器原生 WebSocket 不能安全地设置 `Authorization` 请求头，因此项目使用同一模型和业务空间的 WebRTC SDP 接口建立会话。详见[阿里云 Qwen 实时翻译文档](https://help.aliyun.com/zh/model-studio/qwen3-5-livetranslate-flash-realtime)和[实时 API 总览](https://help.aliyun.com/zh/model-studio/realtime-api-overview)。

## 隐私与安全

- API 请求直接发往阿里云百炼；项目不提供后端、账号、支付、订阅或遥测服务。
- API Key 默认只保存到 `chrome.storage.session`，关闭浏览器后自动清除。
- API Key 不会写入项目文件、网页 DOM、字幕内容或普通日志。
- 音频和翻译文本不会由本扩展保存。
- 浏览器端保存 API Key 的安全性低于后端短期令牌方案，请只在你信任的浏览器配置文件中使用。
- 不要在未经许可的机密会议、课程或其他敏感场景中使用。

## 开发与验证

```bash
npm install
npm run typecheck
npm test
npm run build
```

测试覆盖 Qwen 事件解析、WebRTC SDP 请求、消息路由、字幕增量 / 确认、停止清理、错误脱敏和演示模式。构建产物位于 `dist/`，可直接加载到 Chrome；`dist/` 不提交到仓库。

## 已知限制

- 当前版本面向桌面 Chrome / Chromium。
- 不包含麦克风输入、桌面应用音频、录音文件、说话人分离或中文语音输出。
- 不包含后端服务、账号系统、收费系统和订阅系统。
- 实际翻译效果、费用和可用性取决于阿里云账号、模型权限、余额和网络环境。

## 排错

- 必须从当前视频所在的标签页打开扩展，并在视频正在播放时点击“开始翻译”。
- 如果无法获取网页声音，请重新加载扩展、刷新视频页，并确认页面不是 `chrome://`、Chrome 网上应用店或其他受限页面。
- 如果 Qwen 连接失败，请检查 API Key、余额、模型权限、WebRTC 权限和网络代理设置。
- 如果出现 401、403、CORS 或 SDP 错误，先确认账号是否开通实时 / WebRTC 能力。

## 参与贡献

欢迎提交 Issue 和 Pull Request。提交代码前请阅读[贡献说明](./CONTRIBUTING.md)，不要提交 API Key、Token、私密字幕、录音或包含账户信息的日志和截图。

## 许可证

本项目采用 [MIT License](./LICENSE)。
