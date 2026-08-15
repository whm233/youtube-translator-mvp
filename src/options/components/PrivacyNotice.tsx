export function PrivacyNotice() {
  return (
    <section className="panel privacy-panel">
      <div className="panel-heading">
        <p className="eyebrow">隐私与费用</p>
        <h2>音频会发送到阿里云百炼</h2>
      </div>

      <p>开始翻译后，插件会将当前标签页的音频直接发送给阿里云百炼 Qwen 实时翻译服务。</p>
      <p>页面中的字幕脚本只负责显示。API Key、临时会话密钥和音频不会写入网页 DOM，也不会保存字幕或翻译记录。</p>
      <p>这是 BYOK 版本：费用由你的阿里云百炼账户承担。浏览器端保存 Key 的安全性低于后端短期令牌，不要在未经许可的机密会议中使用。</p>
    </section>
  );
}
