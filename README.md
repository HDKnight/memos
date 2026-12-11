> ✨ 特别赞助：[CodeRabbit — 业界领先的 AI 代码审查](https://coderabbit.link/usememos)。

<h1 id="memos">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/usememos/.github/refs/heads/main/assets/brand/lockup-on-dark.svg" />
    <img src="https://raw.githubusercontent.com/usememos/.github/refs/heads/main/assets/brand/lockup.svg" alt="Memos" width="220" />
  </picture>
</h1>

### 简单记录每天的想法。

Memos 是一款开源、可自托管的笔记应用，把你每天的想法汇集到一条个人时间线里。数据始终属于你自己，哪些私密保存、哪些分享出去，由你决定。

[在线演示](https://demo.usememos.com) · [安装](#快速开始) · [文档](https://usememos.com/docs) · [Discord](https://discord.gg/tfPJa4UmAv)

[![Docker pulls](https://img.shields.io/docker/pulls/neosmemo/memos?style=flat-square&logo=docker)](https://hub.docker.com/r/neosmemo/memos)
[![Latest release](https://img.shields.io/github/v/release/usememos/memos?style=flat-square&label=Release)](https://github.com/usememos/memos/releases)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/usememos/.github/refs/heads/main/assets/previews/timeline-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/usememos/.github/refs/heads/main/assets/previews/timeline-light.png" />
  <img src="https://raw.githubusercontent.com/usememos/.github/refs/heads/main/assets/previews/timeline-light.png" alt="Memos 时间线：笔记编辑器与最近的笔记" />
</picture>

## 关于 Memos

Memos 是一款开源、可自托管的笔记应用，用来记录每天的想法。

- **日常书写。** 一句话就可以是一条笔记；也可以慢慢写一篇长文，用 Markdown 让文字更有条理。
- **个人时间线。** 每条笔记都留在写下它的那一天，所有想法汇成一条可以回顾的时间线。标签把不同日子里相关的想法串起来，方便你重拾某个话题，或找到记得写过的内容。
- **数据归你所有。** 记录保存在你自己的服务器上，数据始终属于你。
- **分享由你掌控。** 哪些保持私密、哪些分享给家人朋友、哪些公开到网上，都由你决定。在共享空间里，你可以和他人一起书写，每个人仍然保有自己的笔记。

## 本仓库新增功能

本仓库是 [usememos/memos](https://github.com/usememos/memos) 的分支，在官方版本基础上增加了：

- **多级文件夹。** 每个空间以及个人笔记都可以建立任意层级的文件夹；一条笔记最多放在一个文件夹里。空间文件夹由空间成员共同管理，个人文件夹只有自己可见。打开文件夹会列出它及所有子文件夹中的笔记。支持在侧边栏新建、重命名、移动、删除（只能删除空文件夹），以及拖拽整理。
- **编辑器视图切换。** 编辑笔记时可以在实时预览、源码、分栏、预览四种视图之间切换（快捷键 Ctrl/Cmd+Alt+P）。

设计说明见 [`docs/design/folders.md`](docs/design/folders.md)。

## 快速开始

安装好 Docker 后运行：

```bash
docker run -d \
  --name memos \
  -p 5230:5230 \
  -v ~/.memos:/var/opt/memos \
  neosmemo/memos:stable
```

打开 http://localhost:5230 并创建第一个账号。Memos 的所有数据都保存在 `~/.memos` 中，备份这一个目录即可。

以上命令使用的是官方镜像，不包含本仓库新增的功能。要使用本仓库的版本，需要自行构建镜像（参见 `scripts/Dockerfile`，构建前先运行 `cd web && pnpm release` 打包前端）。

Docker Compose、Kubernetes、直接运行二进制等其他部署方式，见[部署指南](https://usememos.com/docs/deploy)。

## 升级

版本号格式为 `YY.MM.N`，候选版本为 `YY.MM.N-rc.K`，不带 `v` 前缀。Docker 标签 `stable` 跟随正式版本；月份标签（如 `26.10`）跟随该月最新的正式版本；`canary` 跟随开发构建。如果从 v0.31.0 之前的版本升级，需要先运行一次 [v0.31.0](https://github.com/usememos/memos/releases/tag/v0.31.0)，详见[升级要求](store/migration/README.md)。

## 周边工具

- [网页剪藏插件](https://usememos.com/web-clipper)，支持 [Chrome](https://chromewebstore.google.com/detail/memos-web-clipper/nebaoebnljalfegiidibihhkebeiklbl) 和 [Firefox](https://addons.mozilla.org/en-US/firefox/addon/memos-web-clipper/)，可以把网页、选中的文字和图片以 Markdown 格式保存到笔记中，并附上原文链接。
- [Memogram](https://github.com/usememos/telegram-integration) 是一个 Telegram 机器人，可以把你的消息和图片保存到 Memos。
- 通过 [API](https://usememos.com/docs/api/latest) 和 [MCP 服务](https://usememos.com/docs/integrations/mcp)，可以把 Memos 接入你自己的脚本和 AI 工具。

## 赞助商

<p>
  <a href="https://coderabbit.link/usememos" target="_blank" rel="noopener"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/usememos/.github/refs/heads/main/assets/sponsors/coderabbit/white-typemark.svg" /><img src="https://raw.githubusercontent.com/usememos/.github/refs/heads/main/assets/sponsors/coderabbit/orange-typemark.svg" alt="CodeRabbit" height="40" align="middle" /></picture></a>
  &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;
  <a href="https://www.testmuai.com/?utm_medium=sponsor&utm_source=memos" target="_blank" rel="noopener"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/usememos/.github/refs/heads/main/assets/sponsors/testmuai/white.png" /><img src="https://raw.githubusercontent.com/usememos/.github/refs/heads/main/assets/sponsors/testmuai/black.png" alt="TestMu AI" height="30" align="middle" /></picture></a>
</p>

可以通过 [GitHub Sponsors](https://github.com/sponsors/usememos) 赞助 Memos。

## 帮助与贡献

有问题可以查阅[文档](https://usememos.com/docs)，或到 [Discord](https://discord.gg/tfPJa4UmAv)、[GitHub Discussions](https://github.com/usememos/memos/discussions) 提问。Bug 和建议请提交到 [issues](https://github.com/usememos/memos/issues/new/choose)。贡献代码请先阅读[贡献指南](https://usememos.com/docs/development/contributing)。

## Star 历史

<p>
  <a href="https://www.star-history.com/usememos/memos"><picture><source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/badge?repo=usememos/memos&type=rank&theme=dark" /><source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/badge?repo=usememos/memos&type=rank" /><img alt="Star History Rank" src="https://api.star-history.com/badge?repo=usememos/memos&type=rank" /></picture></a>
  <a href="https://www.star-history.com/usememos/memos"><picture><source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/badge?repo=usememos/memos&type=trending&theme=dark" /><source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/badge?repo=usememos/memos&type=trending" /><img alt="GitHub Trending Repository of the Day" src="https://api.star-history.com/badge?repo=usememos/memos&type=trending" /></picture></a>
</p>

## 许可证

Memos 基于 [MIT 许可证](LICENSE)开源。
