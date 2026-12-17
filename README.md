# 侧栏余额

在左侧栏左下角账号栏的头像和用户名右侧，显示一枚克制的余额胶囊：小号「余额」标签加深色等宽数字金额。它和「设置 → 账户」里的充值余额是同一条数据。在 DSH Desktop 0.3.0-rc.3 上开发并验证。

![侧栏余额界面示意（虚拟预览图，演示数据）](docs/preview.png)

*虚拟预览图：图中的“林夏”和“¥128.50”均为演示数据，非实际账户截图。*

## 安装

1. 打开 DeepSeek Harness 的「插件」页面。
2. 通过添加本地插件选择本目录（目录中有 `package.json` 与 `cordis.patch.yml`）。
3. 启用「侧栏余额」后立即生效。

也可以在启用了 plugin_manager 的会话中，用 `install_bundle` 把本目录安装到自己的 profile。停用或从「插件」页移除此 bundle 即可恢复原样。

## 行为

- 仅登录 DeepSeek 账户后显示；未登录时完全隐藏。
- 金额按账户设置页的规则格式化：两位小数、千分位、`<¥0.01` 等。
- 刷新时机：账号状态变化、`account-ui/refresh` 事件、窗口重新获得焦点、页面重新可见，以及页面可见时每分钟一次。
- 悬停账号行、点击余额胶囊仍走原来的账号菜单按钮（胶囊设置 `pointer-events: none`，不会拦截交互）。
- 读取失败显示低调的 `—`，不会把失败显示成零余额；恢复后自动回到金额。
- 使用 DSH 的 `--dsw-alias-*` 主题 token，浅色/深色主题自动适配。

## 数据与隐私

通过客户端现有的 `ctx.remote.account.getBalance(...)` 请求读取充值余额，和「设置 → 账户」页的请求相同。插件不保存凭证，不发起其他网络请求，不记录任何余额数据。

## 实现说明

DSH 的 `settings.launcher` 是单占位槽，账号按钮内部没有额外插槽。插件在 `sidebar.footer.action` 放一个不占布局的槽位宿主，用 React portal 把只读徽章放进原有的账号按钮末尾（`margin-left: auto` 让它贴右对齐）。它依赖当前版本的 `[data-slot="sidebar.settings"]`、`[data-slot="settings.launcher"]` 和按钮的 `data-collapsed` 标记；DSH 升级后若这些标记变化，需要同步调整选择器。

停用或卸载插件即可完全恢复原样。
