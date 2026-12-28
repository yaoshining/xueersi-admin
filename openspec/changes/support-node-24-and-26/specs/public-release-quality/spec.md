# Spec Delta

## MODIFIED Requirements

### Requirement: 自动化质量检查

CI SHALL 对推送和 PR 分别在 Node 24 和 26 执行锁文件安装、公开内容检查、OpenSpec 验证、格式、lint、类型、测试、构建及合成数据端到端测试，不需要真实账号。

#### Scenario: 不提供官方凭据

- **WHEN** CI 没有任何学而思令牌
- **THEN** 两个版本均能完成全部质量检查

#### Scenario: 版本独立验收

- **WHEN** 某个 Node 版本的测试失败
- **THEN** 另一个版本仍可独立完成验证，失败报告可按版本区分，整体检查不得通过
