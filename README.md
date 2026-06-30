<p align="center">
  <img src="assets/banner.png" alt="DebugSeek — Hunt the bugs in AI-generated code" width="100%" />
</p>

<p align="center">
  <img src="assets/logo.png" alt="DebugSeek logo" width="120" />
</p>

<p align="center">
  <strong>AI Native 程序员的抓虫训练场</strong><br/>
  你不是在写代码，你是在<strong>审判 AI 的代码</strong>。
</p>

<p align="center">
  <a href="#快速开始">快速开始</a> ·
  <a href="#功能">功能</a> ·
  <a href="#难度分级">难度</a> ·
  <a href="#开发">开发</a>
</p>

---

## 这是什么

**DebugSeek** 是一个 **VSCode / Cursor 扩展**：调用 [DeepSeek](https://platform.deepseek.com) 自动出题——生成「看起来正常、能跑，但被故意埋了逻辑漏洞」的代码；你来读 spec、找 bug、用自然语言描述，AI **逐条判题并讲解**。

不是又一个 LeetCode。不考手写反转链表，考的是 AI 时代真正高频的能力：

> **读得懂 AI 的代码 · 找得出 AI 的 bug · 补得上 AI 的遗漏**

## 功能

- **两阶段 AI 出题**：先规划题面与漏洞清单，再生成代码（`wrongSnippet` 校验，避免「答案写了、代码没改」的废题）
- **四档难度**：从 Vibe Coding 小白（十几行 + 逐行注释 + 1 个漏洞）到专业级（多文件耦合 + 3~4 个漏洞）
- **逐条判题**：选中代码 → `Ctrl+Alt+B` → 描述问题 → AI 当场讲解，可一条一条找
- **同一题共享上下文**：出新题才换对话，AI 记得你已经提交过什么
- **复盘记录**：结束本题自动生成总结，写入本地 `.debugseek/`（不会进 git）

## 难度分级

| 档位 | 适合谁 | 代码规模 | 注释 | 漏洞数 |
|------|--------|----------|------|--------|
| **Vibe Coding 小白** | 完全新手 | 1 文件 · 15~40 行 | 几乎逐行大白话 | 1 |
| **理解代码语法** | 能跟读语法 | 1 文件 · 40~80 行 | 函数 + 关键点 | 1~2 |
| **理解逻辑架构** | 看懂模块协作 | 2 文件 · 80~150 行 | 函数级业务注释 | 2 |
| **专业级别** | 资深 reviewer | 3~4 文件 · 150~250 行 | 模块级笼统注释 | 3~4 |

## 快速开始

### 1. 安装扩展

**从 VSIX 安装（推荐）**

```bash
git clone git@github.com:mulan2022/DebugSeek.git
cd DebugSeek/debugseek
npm install && npm run compile
npx @vscode/vsce package --allow-missing-repository
```

在 VSCode / Cursor：**扩展 → … → 从 VSIX 安装** → 选 `debugseek-0.1.4.vsix` → 重载窗口。

**或开发模式**：用编辑器打开 `debugseek/` 文件夹 → 按 `F5`。

### 2. 准备

1. 安装 [Node.js 18+](https://nodejs.org/)
2. 在 [DeepSeek 平台](https://platform.deepseek.com) 创建 API Key（仅存本机 SecretStorage，不会写入仓库）
3. **打开一个工作区文件夹**（文件 → 打开文件夹）

### 3. 开练

1. 点左侧 **DebugSeek** 图标 → 设置 API Key
2. 选语言 / 场景 / 难度 → **出新题**（`Ctrl+Shift+D`）
3. 读 spec → 选中可疑代码 → **`Ctrl+Alt+B`** → 描述问题 → 提交
4. 卡住 → `Ctrl+Shift+H` 要提示 → 结束 → 看复盘

## 命令与快捷键

| 功能 | 快捷键 (Win/Linux) | Mac |
|------|-------------------|-----|
| 出新题 | `Ctrl+Shift+D` | `Cmd+Shift+D` |
| 标记此处并提交 | `Ctrl+Alt+B` | `Cmd+Alt+B` |
| 给点提示 | `Ctrl+Shift+H` | `Cmd+Shift+H` |

> `Ctrl+Shift+B` 易与浏览器冲突，故改用 `Ctrl+Alt+B`。

## 配置

| 设置 | 默认 | 说明 |
|------|------|------|
| `debugseek.apiBaseUrl` | `https://api.deepseek.com` | API 地址 |
| `debugseek.model` | `deepseek-chat` | 模型 |

## 项目结构

```
DebugSeek/
├── assets/           # Logo、GitHub 宣传图
├── debugseek/        # VSCode / Cursor 扩展源码
└── README.md
```

本地做题数据在 `<工作区>/.debugseek/`，已加入 `.gitignore`，**不会**被提交。

## 开发

```bash
cd debugseek
npm install
npm run watch    # 监听编译
# F5 启动扩展开发主机
```

详见 [`debugseek/README.md`](debugseek/README.md)。

## 路线图

- [x] MVP：出题 → 逐条找 bug → AI 判题 → 复盘
- [x] 两阶段出题 + wrongSnippet 校验
- [x] 四档难度与注释规范
- [ ] `dotnet test` / `pytest` 客观校验层
- [ ] 社区题库与 Web 平台

## 贡献

欢迎 Issue / PR！请**不要**提交 `.debugseek/`、API Key 或 `.vsix` 构建产物。

## License

[MIT](LICENSE)
