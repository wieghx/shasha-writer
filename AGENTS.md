# 约定

Shasha Writer 是给长篇小说用的桌面软件。改代码时守住下面这些边界。

## 壳

窗口是 Electron，前端是 React。Windows 和 macOS 都用 Electron 自带的 Chromium。

渲染进程负责界面。密钥和模型请求留在主进程和内核里。

## 内核

内核是 DeepSeek Harness。版本钉在 `kernel/package.json`，并写在 `kernel/src/harness.js` 的 `PIN`。当前是 `0.2.2-rc.5`。升级时两处一起改。

自检和会话只用项目里安装的这份 `dsh`。Harness 的家目录是 `kernel/var/`。桌面版的 `~/.dsh` 和 `~/.local/bin/dsh` 不参与这个应用。

## 密钥

用户的模型密钥写入 `kernel/var/` 下的凭据文件。配置里只留凭据引用。保存之后界面只显示脱敏结果。

设置做在自己的窗口里，由内核写入上面的家目录。

## 产品

写作台包含大纲、人物、右边的改稿对话和模型选择。对话里用 @称呼 点设置里的角色，改选中的文字，或在光标处写。蛙蛙写作只用来对照这些能力。页面、文案、图片和提示词在这个仓库里写。漫剧、投稿和会员计费留在范围外。

这个仓库和 agent-flow 无关。

## 仓库

`node_modules/`、`dist/`、`kernel/var/` 留在 Git 之外。`kernel/var/` 里会有凭据。

架构、书在磁盘上的放法、或路线变了，同一笔提交里更新 `docs/`。没有这类变化就别改文档。
