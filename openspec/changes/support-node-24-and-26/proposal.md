# Proposal

## Why

工作区只允许 Node 24，使用 Node 26 时 pnpm 在执行测试或启动服务前就会退出。需要在保留 Node 24 基线的同时验证并支持 Node 26，特别是依赖原生模块的 SQLite 读写。

## What Changes

- 严格允许 Node 24.x 和 26.x，不放开 25.x 或后续未验证的大版本。
- 在两个版本下分别安装锁定依赖并运行现有完整 CI，区分失败报告。
- 说明本机默认版本和跨大版本切换时原生依赖的处理方式。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `workspace-foundation`：统一的安装、测试、构建与运行入口兼容两个 Node 主版本。
- `public-release-quality`：持续集成分别验证两个受支持版本。

## Impact

涉及根包运行时声明、GitHub Actions 和开发文档。沿用现有 pnpm 和锁文件、Node 24 构建目标与 NAS 镜像，不改业务接口、数据格式或全局运行时。
