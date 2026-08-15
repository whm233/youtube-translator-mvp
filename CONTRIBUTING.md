# 贡献说明

## 本地验证

```bash
npm install
npm run typecheck
npm test
npm run build
```

在 `chrome://extensions` 开启开发者模式后加载生成的 `dist/`。

## 隐私与安全

不要提交、粘贴或上传：

- 真实 OpenAI API Key、client secret、Bearer token 或请求头。
- 视频标题、参与者姓名、私密字幕、录音或浏览器 profile 数据。
- 含账户信息或私密内容的截图、HAR、日志、`.env` 文件。

修改存储、权限、消息、CSP 或密钥流程时，请同时更新 [SECURITY.md](./SECURITY.md) 和 [docs/MANUAL_QA.md](./docs/MANUAL_QA.md)。
