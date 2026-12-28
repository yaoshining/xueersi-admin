import { type ReactNode, useLayoutEffect } from 'react';
import { Link, useLocation } from 'react-router';
import {
  CalendarDays,
  ClipboardCheck,
  Ellipsis,
  History,
  MessageSquareText,
  Moon,
  Settings,
  ShieldAlert,
  ShieldCheck,
  SquarePen,
  Sun,
  Tablet,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Brand, Choice, MotionContent } from './shared';
import { ThemeControl, useTheme } from './theme-provider';

const navigation = [
  { path: '/', label: '作业安排', short: '作业', icon: ClipboardCheck },
  { path: '/calendar', label: '任务总览', short: '总览', icon: CalendarDays },
  { path: '/drafts', label: '作业草稿', short: '草稿', icon: SquarePen },
  { path: '/sync', label: '同步记录', short: '同步', icon: History },
  { path: '/family', label: '家庭与设备', short: '', icon: Users },
  {
    path: '/assistant',
    label: '会话操作',
    short: '会话',
    icon: MessageSquareText,
  },
  { path: '/settings', label: '设置', short: '更多', icon: Settings },
];

type Option = { label: string; value: string };

export function Workspace({
  children,
  href,
  detail,
  child,
  childOptions,
  device,
  onChildChange,
  mode,
  connected,
  demo,
  exitDemo,
  health,
}: {
  children: ReactNode;
  href: (path: string) => string;
  detail: boolean;
  child: string;
  childOptions: Option[];
  device: Option;
  onChildChange: (value: string) => void;
  mode: string;
  connected: boolean;
  demo: boolean;
  exitDemo: () => void;
  health: 'pending' | 'error' | 'success';
}) {
  const { pathname } = useLocation();
  const { resolved, setPreference } = useTheme();
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [pathname]);

  function navLinks(mobile: boolean) {
    return navigation.map(({ path, label, short, icon }) => {
      if (mobile && !short) return null;
      const more = mobile && path === '/settings';
      const Icon = more ? Ellipsis : icon;
      const active =
        pathname === path ||
        (path === '/' && detail) ||
        (path !== '/' && pathname.startsWith(path + '/')) ||
        (more && pathname === '/family');
      return (
        <Link
          key={path}
          to={href(path)}
          aria-current={active ? 'page' : undefined}
        >
          <Icon aria-hidden="true" />
          {mobile ? short : label}
        </Link>
      );
    });
  }

  return (
    <div className={cn('app-shell', detail && 'show-mobile-detail')}>
      <a href="#main-content" className="skip-link">
        跳到主要内容
      </a>
      <header className="workbench-header">
        <Brand />
        <nav className="sidebar-nav" aria-label="主导航">
          {navLinks(false)}
        </nav>
        <div className="context-bar">
          <Choice
            label="当前孩子"
            icon={!connected && !demo ? Users : undefined}
            prefix={(connected || demo) && <img alt="" src="/images/cat.svg" />}
            value={child}
            options={childOptions}
            onChange={onChildChange}
          />
          <Choice
            label="目标学习机"
            icon={Tablet}
            value={device.value}
            options={[device]}
            onChange={() => {}}
          />
        </div>
        <div className="sidebar-bottom">
          <ThemeControl />
          <p>非官方 · 本地家庭工作台</p>
        </div>
        <Button
          variant="ghost"
          size="icon-touch"
          className="quick-theme"
          aria-label={resolved === 'dark' ? '切换为浅色主题' : '切换为深色主题'}
          onClick={() => setPreference(resolved === 'dark' ? 'light' : 'dark')}
        >
          {resolved === 'dark' ? <Moon /> : <Sun />}
        </Button>
      </header>
      <div className="app-body">
        <div className="mode-bar" data-demo={demo || undefined}>
          <span
            className="mode-label"
            data-connected={(connected && !demo) || undefined}
          >
            {demo ? '演示模式 · 全部内容均为合成数据' : mode}
          </span>
          {demo && (
            <>
              <Button variant="ghost" size="touch" onClick={exitDemo}>
                退出演示
              </Button>
              <span className="account-state">{mode}</span>
            </>
          )}
          <span className="health-state" data-state={health} role="status">
            {health === 'error' ? (
              <ShieldAlert aria-hidden="true" />
            ) : (
              <ShieldCheck aria-hidden="true" />
            )}
            {health === 'pending'
              ? '正在检查本机服务'
              : health === 'error'
                ? '本机服务不可用'
                : '本机服务正常'}
          </span>
        </div>
        <main id="main-content" className="workspace" tabIndex={-1}>
          <MotionContent identity={pathname}>{children}</MotionContent>
        </main>
      </div>
      <nav className="mobile-nav" aria-label="移动主导航">
        {navLinks(true)}
      </nav>
    </div>
  );
}
