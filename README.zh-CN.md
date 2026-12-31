# PI WEB

[English](README.md) | 简体中文

[![Release](https://github.com/Gang-of-Beads/pi-web/actions/workflows/publish.yml/badge.svg)](https://github.com/Gang-of-Beads/pi-web/actions/workflows/publish.yml)
[![npm version](https://img.shields.io/npm/v/@gang-of-beads/pi-web)](https://www.npmjs.com/package/@gang-of-beads/pi-web)
[![Node.js](https://img.shields.io/node/v/@gang-of-beads/pi-web)](package.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**PI WEB 是 [Pi Coding Agent](https://github.com/earendil-works/pi/tree/main/packages/coding-agent) 的 Web 界面，让 agent 会话在你的机器或服务器上的真实工作区中持续运行。**

让 agent 在你的代码、工具、凭据和构建缓存所在的地方运行，并在任意浏览器中监督它们。

![PI WEB](docs/assets/pi-web-banner.png)

https://github.com/user-attachments/assets/35facc09-05c0-4452-90d7-8e033f8b6714

![PI WEB on a desktop: sessions, a conversation and the project's files](docs/assets/pi-web-desktop.png)

<p align="center">
  <img src="docs/assets/pi-web-mobile.png" alt="The session board on a phone" width="32%">
  <img src="docs/assets/pi-web-mobile-goto.png" alt="The Go to menu on a phone" width="32%">
  <img src="docs/assets/pi-web-mobile-light.png" alt="A conversation on a phone in Material Light" width="32%">
</p>
<p align="center"><em>在手机上：会话看板（session board）、Go to 菜单，以及浅色主题下的一段对话。</em></p>

## 为什么选择 PI WEB？

当工作环境持续存在时，agent 驱动的开发效果更好。PI WEB 让你可以：

- 在浏览器断开连接后，让 Pi Coding Agent 会话继续存活；
- 在真实的代码仓库和 git worktree 中运行 agent；
- 同时监督多个会话；
- 在笔记本电脑、手机、平板和台式机之间切换；
- 把服务器、工作站或远程开发机作为 agent 的运行时；
- 在同一个 Web 界面中管理项目、工作区、文件、终端、会话和其他机器；
- 原样带上你的 Pi 配置：Pi 包、扩展、技能（skills）和提示模板在每个会话里照常加载，扩展的对话框、通知和小组件直接显示在浏览器里（[PI WEB 下的 Pi 扩展](docs/pi-extensions.md)）；
- 按自己的需要改造：用插件给页面加功能，或基于 PI WEB Core 构建自己的应用（[在 PI WEB 上开发](#在-pi-web-上开发)）；
- 跨地点使用多台机器：把家里的服务器、工作站、笔记本和云端开发机放进同一个 Tailscale tailnet，加到同一个 PI WEB 页面里（[机器](docs/machines.md)），再用 [Tailscale Serve](docs/install.md#remote-access) 让你的每台设备都能通过 HTTPS 打开它们，不用向公网开放任何端口。手机、平板、笔记本无论在哪都能远程打开同样的会话：在桌前开始的任务，路上用手机接着看、接着回复。

浏览器是控制面，工作则留在能够持续运行的地方。参见[远程优先开发（Remote-first development）](docs/remote-first.md)。

## 快速开始

环境要求：

- Node.js 22.19.0 或更高版本以及 npm，需位于登录 shell 的 `PATH` 中，并且无需 `sudo` 即可执行 `npm install -g`；关于 nvm 和发行版软件包，参见[环境要求（Requirements）](docs/install.md#requirements)
- Pi Coding Agent 1.5.2 或更高版本，并已为你的用户完成配置
- git 以及你的 agent 所需的开发工具；在 Linux 上还需要 python3、make 和 C++ 编译器（例如 `build-essential`），npm 会用它们来构建终端
- 带有用户级服务管理器（systemd 或 launchd）的 Linux 或 macOS，Windows 10 或 11（用户级计划任务），或 [Android 上的 Termux（Termux on Android）](docs/install.md#termux-android)（termux-services）

### 推荐配置

在代码所在的机器上运行带 Gang of Beads 预设的 PI WEB，通过 Tailscale Serve 将其发布到你的 tailnet，然后在手机上使用。

1. 将 PI WEB 安装为用户级服务，并附带 [Gang of Beads 预设（Gang of Beads preset）](docs/install.md#gang-of-beads-preset)中的 agent 工具和 Web 插件：

   ```bash
   curl -fsSL https://raw.githubusercontent.com/Gang-of-Beads/pi-web/main/install.sh | sh -s -- --preset gang-of-beads
   ```

   在 Linux 服务器上，还需运行 `sudo loginctl enable-linger "$USER"`，这样在你退出登录后服务仍会继续运行。

   在 Windows 上，改为在 PowerShell 中运行：

   ```powershell
   $env:PI_WEB_PRESET = "gang-of-beads"; irm https://raw.githubusercontent.com/Gang-of-Beads/pi-web/main/install.ps1 | iex
   ```

2. 通过 [Tailscale Serve](docs/install.md#remote-access) 将其发布到你的 tailnet（已启用 MagicDNS 和 HTTPS 证书）。PI WEB 仍保持在 loopback（本机回环地址）上，而你的设备可以获得语音听写和剪贴板所需的 HTTPS：

   ```bash
   tailscale serve --bg --https=8504 http://127.0.0.1:8504
   ```

3. 在已登录同一 tailnet 的手机上打开 `https://<machine>.<tailnet>.ts.net:8504`，并将其添加到主屏幕（Safari：**Share → Add to Home Screen**）。它会像 App 一样打开：参见[在 iPhone 或 iPad 上安装（Install on iPhone or iPad）](docs/install.md#install-on-iphone-or-ipad)。

仅安装 PI WEB，不带预设：

```bash
curl -fsSL https://raw.githubusercontent.com/Gang-of-Beads/pi-web/main/install.sh | sh
```

在 Windows 上，于 PowerShell 中运行（详见 [Windows](docs/install.md#windows)）：

```powershell
irm https://raw.githubusercontent.com/Gang-of-Beads/pi-web/main/install.ps1 | iex
```

然后打开 <http://127.0.0.1:8504>，或按第 2 步的方式发布。

npm、Nix、Home Manager、Docker、通过 Pi 安装、WSL 以及手动运行：参见[安装指南（installation guide）](docs/install.md)。

日常命令：

```bash
pi-web status
pi-web logs
pi-web restart
pi-web doctor
pi-web version
pi-web uninstall
```

## 核心模型

```text
Machine     a PI WEB runtime: the one you opened, or another one you added
Project     a folder on that machine
Workspace   a working folder of the project: the project folder, or with Git, each worktree
Session     a Pi Coding Agent chat running inside a workspace
```

<!-- zh-only -->
| 概念 | 含义 |
|---|---|
| 机器（Machine） | 一个 PI WEB 运行时：你打开的那个，或你添加的另一个 |
| 项目（Project） | 该机器上的一个文件夹 |
| 工作区（Workspace） | 项目的一个工作文件夹：即项目文件夹本身；使用 Git 时，则是每个 worktree |
| 会话（Session） | 在工作区内运行的一个 Pi Coding Agent 聊天 |

典型流程：添加项目，选择工作区或 git worktree，启动会话，让 agent 工作，稍后再从任意浏览器回来。

## 在 PI WEB 上开发

可以扩展 PI WEB 的页面、构建自己的应用，或扩展 agent：

| 你想做的事 | 写什么 | 从这里开始 |
|---|---|---|
| 给 PI WEB 加页面、操作、主题，或换一种方式显示工具调用和消息 | **PI WEB 插件**，可以带一个服务端 | [插件开发指南（Plugin authoring）](docs/plugin-authoring.md) |
| 做一个自己的浏览器应用，页面、导航和布局都由你定 | 基于 **PI WEB Core** 的应用 | [PI WEB Core](docs/core.md) |
| 给 agent 增加工具、命令或钩子 | **Pi 扩展** | 先看 [Pi 的扩展指南（Extensions）](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/extensions.md)，再看 [PI WEB 下的 Pi 扩展（Pi extensions under PI WEB）](docs/pi-extensions.md) |

### 插件

Files、Git、Terminal 和 Goals 就是 PI WEB 自带的插件。其他插件的安装方式与 Pi 包相同：在 **Settings → Pi Packages** 里安装，或运行 `pi install`。[插件和包列表](docs/plugins.md#packages)里有主题、语音听写、后台任务、子 agent、工作流卡片等。

### 你自己的应用

PI WEB Core 是一个浏览器客户端库，与 PI WEB 自带页面使用同一套运行时。它跟踪机器、项目和会话，发送消息，并补回断线期间漏掉的更新；屏幕上显示什么由你决定。可选的 [UI Kit](docs/ui-kit.md) 提供一个会话列表，以及自带页面所用的对话记录、输入框、选择器和设置表单，每个都可以单独使用。

下面就是一个完整的应用，包含会话列表、实时对话和输入框：

```js
import { createPiWebClient } from "@gang-of-beads/pi-web/core";
import { Composer } from "@gang-of-beads/pi-web/ui/composer";
import { SessionList } from "@gang-of-beads/pi-web/ui/sessions";
import { Transcript } from "@gang-of-beads/pi-web/ui/transcript";
import "@gang-of-beads/pi-web/ui/tokens.css";

const client = createPiWebClient();
const list = new SessionList();
const transcript = new Transcript();
const composer = new Composer();

list.client = client;
list.machineId = "local";
list.onSelect = (session) => client.fleet.openSession(session);
client.conversation.onDidChange(() => {
  transcript.visit = composer.visit = client.conversation.current();
});

list.style.maxHeight = "30vh";
transcript.style.height = "50vh";
document.body.className = "pi-web";
document.body.append(list, transcript, composer);
```

安装与服务器版本相同的 `@gang-of-beads/pi-web`，打包这个文件，让页面与 PI WEB 同源，并把页面的 `<base>` 设为 PI WEB 的地址（末尾要带斜杠）：参见[创建客户端（Start a client）](docs/core.md#start-a-client)。

只运行你信任的插件和应用：它们以你的权限访问 PI WEB，插件的服务端还会以你的系统用户身份运行。

## 安全

PI WEB 没有用户账户，并假定用户、代码仓库和服务器路径都是可信的；它不是沙箱，也不是多用户平台。请将它保持在 localhost、私有网络、SSH 隧道或经过身份验证的反向代理上，绝不要直接暴露在公网上；可选的[访问令牌（access token）](docs/install.md#require-an-access-token)可以再增加一层保护。威胁模型以及如何报告漏洞，参见 [SECURITY.md](SECURITY.md)。

## 文档

- [安装（Install）](docs/install.md)：环境要求、安装选项、服务、更新、远程访问
- [配置（Configuration）](docs/config.md)：配置文件、配置键、环境变量、重启规则
- [机器（Machines）](docs/machines.md)：在同一个页面中使用多台 PI WEB 机器
- [远程优先开发（Remote-first development）](docs/remote-first.md)
- [插件（Plugins）](docs/plugins.md)：安装和管理 PI WEB 插件与 Pi 包
- [插件开发指南（Plugin authoring）](docs/plugin-authoring.md)、[插件 API 参考（plugin API reference）](docs/plugin-api.md)和[约定（conventions）](docs/plugin-conventions.md)
- [PI WEB Core](docs/core.md) 和 [UI Kit](docs/ui-kit.md)：构建你自己的浏览器应用
- [PI WEB 下的 Pi 扩展（Pi extensions under PI WEB）](docs/pi-extensions.md)
- [常见问题与故障排查（FAQ and troubleshooting）](docs/faq.md)
- [架构（Architecture）](docs/architecture.md)，面向贡献者

## 参与贡献

开发环境搭建、检查项以及对 Pull Request 的要求，参见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可证

MIT © 2026 Gang of Beads 贡献者。参见 [LICENSE](LICENSE) 和 [NOTICE](NOTICE)。

<!-- zh-only -->
> 本文译自英文版 [README.md](README.md)。如有出入，以英文版为准。
