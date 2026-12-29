# Spec Delta

## MODIFIED Requirements

### Requirement: 独立应用及统一检查

系统 SHALL 通过 pnpm workspace 管理 web、api、extension 三个独立应用，并提供根目录统一的类型、格式、测试和构建命令。工作区 MUST 仅接受 Node 24.x 和 26.x。

#### Scenario: 干净环境构建

- **WHEN** 分别在 Node 24 和 Node 26 上按同一锁文件独立安装依赖并运行统一检查
- **THEN** 两个环境均检查成功，并分别产出 Web 静态文件、API 程序与 MV3 扩展构建

#### Scenario: 本机持久化

- **WHEN** 在任一受支持版本上安装匹配的依赖，使用临时数据库保存合成草稿并重新打开
- **THEN** 可以读回、更新和删除该草稿，无需连接真实账号

#### Scenario: 非支持版本

- **WHEN** 使用 Node 23、25 或 27 检查根包的运行时要求
- **THEN** 版本均不满足要求，工作区保持严格版本检查
