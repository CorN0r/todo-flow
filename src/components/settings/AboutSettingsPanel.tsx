import { useEffect, useState } from 'react';
import { BookOpen, Bug, Check, Copy, ExternalLink, GitBranch, ListChecks } from 'lucide-react';
import { toast } from 'sonner';
import {
  APP_META,
  formatDiagnosticInfo,
  loadRuntimeAppInfo,
  openExternalLink,
  type RuntimeAppInfo,
} from '../../lib/appInfo';
import { SettingsCard, SettingsSectionHeader } from './SettingsPrimitives';

export function AboutSettingsPanel() {
  const [appInfo, setAppInfo] = useState<RuntimeAppInfo>({
    name: APP_META.name,
    version: APP_META.fallbackVersion,
    tauriVersion: null,
  });
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadRuntimeAppInfo().then((info) => {
      if (!cancelled) setAppInfo(info);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const handleCopyInfo = async () => {
    const text = formatDiagnosticInfo(appInfo);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.success('已复制软件与环境信息');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('复制失败，请手动记录版本号');
    }
  };

  const handleOpenLink = async (url: string) => {
    try {
      await openExternalLink(url);
    } catch (err) {
      toast.error(`无法打开链接: ${String(err)}`);
    }
  };

  const infoItems: { label: string; value: string; mono?: boolean }[] = [
    { label: '当前版本', value: `v${appInfo.version}`, mono: true },
    { label: '运行框架', value: appInfo.tauriVersion ? `Tauri v${appInfo.tauriVersion}` : 'Tauri v2', mono: true },
    { label: '开源协议', value: APP_META.license },
    { label: '数据存储', value: APP_META.storage },
    { label: '应用标识', value: APP_META.identifier, mono: true },
  ];

  const links = [
    {
      label: '项目仓库',
      desc: '查看源码与版本发布记录',
      url: APP_META.repositoryUrl,
      icon: GitBranch,
    },
    {
      label: '使用文档',
      desc: '功能介绍、快捷键与 MCP 集成指南',
      url: APP_META.docsUrl,
      icon: BookOpen,
    },
    {
      label: '问题反馈',
      desc: '提交 Bug 报告或新功能建议',
      url: APP_META.issuesUrl,
      icon: Bug,
    },
  ];

  return (
    <div className="space-y-6">
      {/* 品牌名片 */}
      <SettingsCard className="p-5">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 bg-[var(--action-primary)] text-[var(--action-primary-ink)]">
              <ListChecks size={21} strokeWidth={1.8} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-[17px] font-semibold tracking-[-0.02em] text-[var(--ink-primary)] leading-tight">
                  {appInfo.name}
                </h4>
                <span
                  data-testid="about-version-badge"
                  className="text-[11px] font-medium font-mono tabular-nums px-2 py-0.5 rounded-md bg-[var(--surface-recessed)] text-[var(--ink-secondary)]"
                >
                  v{appInfo.version}
                </span>
              </div>
              <p className="text-[12.5px] text-[var(--ink-tertiary)] mt-1">
                {APP_META.tagline}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCopyInfo}
            className="inline-flex items-center gap-1.5 text-[12px] px-3 py-1.5 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-recessed)]/50 hover:bg-[var(--surface-hover)] text-[var(--ink-primary)] font-medium transition-colors shrink-0 pressable"
          >
            {copied ? <Check size={13} className="text-[var(--signal-success)]" /> : <Copy size={13} />}
            {copied ? '已复制' : '复制版本信息'}
          </button>
        </div>
      </SettingsCard>

      {/* 软件信息 */}
      <section>
        <SettingsSectionHeader title="软件信息" />
        <SettingsCard divided>
          {infoItems.map((item) => (
            <div key={item.label} className="flex items-center justify-between gap-4 px-4 py-3 text-[13px]">
              <span className="text-[var(--ink-tertiary)]">{item.label}</span>
              <span
                className={
                  item.mono
                    ? 'font-mono text-[12.5px] text-[var(--ink-primary)]'
                    : 'text-[var(--ink-primary)] font-medium'
                }
              >
                {item.value}
              </span>
            </div>
          ))}
        </SettingsCard>
      </section>

      {/* 相关链接 */}
      <section>
        <SettingsSectionHeader title="相关链接" />
        <SettingsCard divided>
          {links.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.label}
                type="button"
                onClick={() => handleOpenLink(item.url)}
                className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[var(--surface-hover)] transition-colors first:rounded-t-xl last:rounded-b-xl"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Icon size={15} className="text-[var(--ink-tertiary)] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-[var(--ink-primary)]">{item.label}</div>
                    <div className="text-[11.5px] text-[var(--ink-muted)] truncate">{item.desc}</div>
                  </div>
                </div>
                <ExternalLink size={14} className="text-[var(--ink-muted)] shrink-0" />
              </button>
            );
          })}
        </SettingsCard>
      </section>

      {/* 技术栈与版权 */}
      <section>
        <SettingsSectionHeader title="构建技术" />
        <SettingsCard className="p-4 space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {APP_META.techStack.map((tech) => (
              <span
                key={tech}
                className="text-[11.5px] px-2.5 py-1 rounded-md bg-[var(--surface-recessed)] text-[var(--ink-secondary)]"
              >
                {tech}
              </span>
            ))}
          </div>
          <p className="text-[11.5px] text-[var(--ink-muted)]">
            © TodoFlow · 基于 {APP_META.license} 开源
          </p>
        </SettingsCard>
      </section>
    </div>
  );
}
