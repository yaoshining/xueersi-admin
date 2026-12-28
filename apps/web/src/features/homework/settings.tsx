import { useState } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { SuccessSchema, type Connection } from '@xueersi/contracts';
import {
  ChevronRight,
  LockKeyhole,
  RefreshCw,
  Tablet,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { StatusBadge } from '@/components/workbench/shared';
import { ThemeControl } from '@/components/workbench/theme-provider';
import { mutateJson } from '@/lib/api';

type Context = {
  connected: Extract<Connection, { status: 'connected' }> | null;
  demo: boolean;
  mode: string;
};

export function FamilyPage({
  connected,
  demo,
  mode,
  childLabel,
  deviceLabel,
}: Context & { childLabel: string; deviceLabel: string }) {
  const authorized = !demo && connected;
  const title = demo
    ? '合成示例'
    : authorized
      ? authorized.canWrite
        ? '已连接 · 提交需确认'
        : '已授权只读连接'
      : mode;
  return (
    <>
      <header className="page-heading">
        <div>
          <h1>家庭与设备</h1>
          <p>确认孩子与目标学习机。</p>
        </div>
      </header>
      <Card>
        <CardHeader>
          <CardTitle>{title}</CardTitle>
          <CardDescription>
            {demo
              ? '仅展示当前示例孩子与设备，不代表真实授权。'
              : authorized
                ? '仅显示本次会话授权的孩子和学习机。未读取完整家庭资料。'
                : '连接官网账号后可显示已授权的孩子和学习机。'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="family-list">
            <div>
              {authorized || demo ? (
                <img src="/images/cat.svg" alt="" />
              ) : (
                <Users aria-hidden="true" />
              )}
              <dt>当前孩子</dt>
              <dd>{childLabel}</dd>
              <dd>
                <StatusBadge tone={authorized ? 'success' : 'info'}>
                  {demo
                    ? '合成示例'
                    : authorized
                      ? authorized.canWrite
                        ? '提交需确认'
                        : '只读'
                      : '未连接'}
                </StatusBadge>
              </dd>
            </div>
            <div>
              <Tablet aria-hidden="true" />
              <dt>目标学习机</dt>
              <dd>{deviceLabel}</dd>
              <dd>
                <StatusBadge tone={authorized ? 'success' : 'info'}>
                  {demo ? '合成示例' : authorized ? '已连接' : '未连接'}
                </StatusBadge>
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>
    </>
  );
}

export function SettingsPage({
  connected,
  mode,
  demo,
  expired,
  refresh,
  familyLink,
}: Context & {
  expired: boolean;
  refresh: () => Promise<unknown>;
  familyLink: string;
}) {
  const client = useQueryClient();
  const [disconnectError, setDisconnectError] = useState('');
  const [disconnecting, setDisconnecting] = useState(false);
  async function disconnect() {
    setDisconnecting(true);
    setDisconnectError('');
    try {
      await mutateJson('/api/v1/session', 'DELETE', SuccessSchema);
      await client.cancelQueries({ queryKey: ['real-homework'] });
      client.removeQueries({ queryKey: ['real-homework'] });
      await refresh();
    } catch {
      setDisconnectError('无法删除本机会话，请检查服务后重试');
    } finally {
      setDisconnecting(false);
    }
  }
  return (
    <>
      <header className="page-heading">
        <div>
          <h1>设置</h1>
          <p>管理外观、本机数据与连接。</p>
        </div>
      </header>
      <Card>
        <CardHeader>
          <CardTitle>外观主题</CardTitle>
          <CardDescription>选择浅色、深色，或跟随设备系统。</CardDescription>
        </CardHeader>
        <CardContent>
          <ThemeControl />
        </CardContent>
      </Card>
      <Card className="connection-card">
        <CardHeader>
          <CardTitle>本地数据与连接</CardTitle>
          <CardDescription>
            草稿保存在本机服务，主题偏好保存在浏览器。
          </CardDescription>
        </CardHeader>
        <CardContent className="connection-options">
          {demo ? (
            <p>请退出演示后管理真实连接。</p>
          ) : connected ? (
            <>
              <p className="persistence">
                <LockKeyhole aria-hidden="true" />
                {connected.persistence === 'encrypted'
                  ? '本机加密保存 · 重启自动恢复'
                  : '尚无本机持久会话'}
              </p>
              <p>
                {connected.verification === 'verified'
                  ? '会话已通过作业读取验证'
                  : '会话已恢复，等待下一次读取验证'}
              </p>
              <p>
                {connected.renewal === 'automatic'
                  ? '使用时自动续期 · 失效后提示重新登录'
                  : '官方会话失效时需重新登录'}
              </p>
              <p className="text-muted-foreground">
                {connected.persistence === 'encrypted'
                  ? '令牌及已授权的续期 Cookie 加密保存在本机，密钥由系统钥匙串管理。关闭页面或重启服务无需重新交接；断开连接会删除这些凭据。'
                  : '当前为临时内存模式，15 分钟后或服务重启需重新连接。'}
              </p>
            </>
          ) : (
            <>
              {expired && <p role="status">{mode}</p>}
              <p>
                在 Chrome
                官网完成本人登录，读取并选择孩子和设备，然后点击验证器的“连接学伴本机后端”。无需手工生成配对文件。
              </p>
            </>
          )}
          <Link className="family-link" to={familyLink}>
            查看家庭与设备
            <ChevronRight aria-hidden="true" />
          </Link>
          <p className="text-muted-foreground">
            非学而思官方产品 · 创建真实作业前须逐条预览并确认。
          </p>
          {disconnectError && <p role="alert">{disconnectError}</p>}
        </CardContent>
        {!demo && (
          <CardFooter className="connection-actions">
            <Button
              size="touch"
              variant="outline"
              onClick={() => void refresh()}
              disabled={disconnecting}
            >
              <RefreshCw data-icon="inline-start" />
              刷新连接状态
            </Button>
            {connected && (
              <Button
                size="touch"
                variant="destructive"
                onClick={() => void disconnect()}
                disabled={disconnecting}
              >
                {disconnecting ? '正在删除会话…' : '断开并删除本机会话'}
              </Button>
            )}
          </CardFooter>
        )}
      </Card>
    </>
  );
}
