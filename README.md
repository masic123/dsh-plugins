# DeepSeek Harness 插件集

为 [DeepSeek Harness（DSH）](https://github.com/deepseek-ai/deepseek-harness) 写的插件集合。每个 `plugins/` 下的子目录都是一个独立的插件 bundle，可以单独安装、启用或移除。

## 示例

### Side Question

![Side Question 示例：主对话右侧打开 Side Question，支线给出答案并提供转为正式对话和归档操作](plugins/dsh-side-question/docs/preview.png)

### 多模型圆桌群聊

![多模型圆桌群聊示例：ChatGPT、Gemini、Qwen、Kimi 与主持人 DeepSeek 多轮讨论并相互反驳](plugins/dsh-group-chat/docs/roundtable-debate.png)

*虚拟演示图：五家模型的对话、反驳与回应均为虚构示例数据，非真实会话截图。*

### 侧栏余额

![侧栏余额示例：账号行右侧的余额胶囊](plugins/dsh-sidebar-balance/docs/account-row-preview.png)

*侧栏余额预览为虚拟示例，账号与金额均为演示数据。*

## 插件

| 插件 | 功能 |
| --- | --- |
| [dsh-side-question](plugins/dsh-side-question/README.md) | **Side Question**：在主对话里用 `/btw <问题>` 发起隔离的支线提问，支持只读查代码、继续追问、停止、转为正式对话，以及归档与撤销。 |
| [dsh-group-chat](plugins/dsh-group-chat/README.md) | **多模型圆桌群聊**：在已开始的对话里切到「群聊」视图，由主持人调度多个模型依次发言、互相参考并总结。 |
| [dsh-sidebar-balance](plugins/dsh-sidebar-balance/README.md) | **侧栏余额**：在左侧栏账号栏的头像与用户名右侧显示已登录 DeepSeek 账户的余额胶囊。 |

## 安装

1. 打开 DeepSeek Harness 的「插件」页面。
2. 选择添加本地插件，然后选中 `plugins/<插件名>/` 目录（目录中有 `package.json` 与 `cordis.patch.yml`）。
3. 启用插件后按各自的 README 配置或使用。

也可以在启用了 `plugin_manager` 的 DSH 会话中，用 `install_bundle` 把对应的插件目录安装到自己的 profile。

- `dsh-side-question` 还需要先安装并启用官方实验插件 `@deepseek-ai/dsh-client-ui-sidechat`（版本 `0.3.0-rc.4`），它提供支线分叉、默认只读策略与右侧栏聊天界面。
- `dsh-group-chat` 的候选模型来自 DSH 的「子智能体模型选择设置」里的 `allowedModels` 白名单，使用前请按自己的账号配置。
- `dsh-sidebar-balance` 仅读取已登录的 DeepSeek 账户余额，不保存凭证。

## 兼容性

`dsh-side-question` 与 `dsh-group-chat` 的 `package.json` 通过 `engines.dsh` 声明兼容范围为 `^0.3.0-rc.4`；`dsh-sidebar-balance` 的 `package.json` 目前未声明 `engines.dsh`。具体版本和已知限制见各个插件目录内的 README。本仓库不包含账号凭证、API Key 或用户数据。
