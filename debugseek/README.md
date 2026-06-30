# DebugSeek 扩展

AI Native 程序员的抓虫训练场。DeepSeek 出题（含逻辑漏洞的多文件代码），你审代码、逐条找漏洞、AI 判题讲解。可在 VSCode 与 Cursor 中运行（同一份 VSIX）。

## 工作流

1. 在活动栏打开 **DebugSeek** 面板，首次使用先「设置 API Key」（密钥仅存于 SecretStorage）。
2. 选语言 / 领域 / 水平，可选填自定义需求，点 **出新题**（`Ctrl+Shift+D`）。
3. 阅读自动打开的代码与面板里的 **题面 spec**。
4. 在编辑器选中可疑代码 → `Ctrl+Alt+B` → 用自然语言描述问题 → 回车提交。AI 逐条判题讲解，可一条一条找。
5. 卡住时 `Ctrl+Shift+H` 取提示（提示条数随难度递减）。
6. 完成后点 **结束本题并总结**，生成复盘 `record.md` 并写入做题历史。

每道题是一段独立对话上下文（spec + 隐藏答案 + 全量代码作为种子，做题者不可见）；出新题才换对话。

## 命令与快捷键

| 命令 | 快捷键 |
| --- | --- |
| 出新题 | `Ctrl+Shift+D` |
| 标记此处（提交发现） | `Ctrl+Alt+B` |
| 给点提示 | `Ctrl+Shift+H` |
| 结束本题并总结 | 命令面板 / 面板按钮 |
| 查看做题历史 | 命令面板 / 面板按钮 |

## 开发

```bash
npm install
npm run compile   # 或 npm run watch
```

按 F5 启动 Extension Development Host 调试。数据落盘在工作区 `.debugseek/` 下。

## 配置

- `debugseek.apiBaseUrl`：DeepSeek API 地址，默认 `https://api.deepseek.com`
- `debugseek.model`：模型名，默认 `deepseek-chat`
