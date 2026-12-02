import { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Tag, CheckSquare, Keyboard, ArrowRight, X } from 'lucide-react';

const STORAGE_KEY = 'todoflow-onboarding-done';

const steps = [
  {
    icon: <Tag size={24} strokeWidth={1.6} />,
    title: '创建你的第一个标签',
    description: '标签可以帮助你按项目或分类管理任务。点击侧边栏右侧的 + 按钮开始吧。',
  },
  {
    icon: <CheckSquare size={24} strokeWidth={1.6} />,
    title: '添加你的第一个任务',
    description: '使用顶部的快速添加按钮输入任务，按 Enter 创建，点击任务可打开详情面板。',
  },
  {
    icon: <Keyboard size={24} strokeWidth={1.6} />,
    title: '掌握快捷键',
    description: '按 ? 查看所有快捷键。Ctrl+K 打开命令面板，Ctrl+B 折叠侧边栏，Ctrl+Shift+T 全局快速添加。',
  },
];

export function OnboardingOverlay() {
  const [visible, setVisible] = useState(() => !localStorage.getItem(STORAGE_KEY));
  const [step, setStep] = useState(0);

  const dismiss = () => {
    setVisible(false);
    localStorage.setItem(STORAGE_KEY, '1');
  };

  if (!visible) return null;

  const current = steps[step];

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 bg-[var(--scrim)] z-[200] flex items-center justify-center p-4"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.96 }}
          transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
          className="popover-surface border border-[var(--line-subtle)] rounded-2xl shadow-[var(--popover-shadow)] p-8 max-w-[360px] w-full text-center"
        >
          {/* Step indicator */}
          <div className="flex justify-center gap-1.5 mb-7">
            {steps.map((_, i) => (
              <div
                key={i}
                className={`h-1 rounded-full transition-all ${
                  i === step ? 'w-5 bg-[var(--ink-primary)]' : 'w-1.5 bg-[var(--line-strong)]'
                }`}
              />
            ))}
          </div>

          {/* Icon */}
          <div className="inline-flex p-3.5 rounded-2xl bg-[var(--surface-recessed)] border border-[var(--line-hairline)] text-[var(--ink-primary)] mb-5">
            {current.icon}
          </div>

          {/* Content */}
          <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-[var(--ink-primary)] mb-2">
            {current.title}
          </h2>
          <p className="text-[13px] text-[var(--ink-secondary)] mb-8 leading-relaxed">
            {current.description}
          </p>

          {/* Actions */}
          <div className="flex items-center justify-between">
            <button
              onClick={dismiss}
              className="text-[12px] text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] transition-colors flex items-center gap-1"
            >
              <X size={13} />
              跳过
            </button>

            <button
              onClick={() => {
                if (step < steps.length - 1) {
                  setStep(step + 1);
                } else {
                  dismiss();
                }
              }}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] text-[13px] font-medium transition-colors pressable"
            >
              {step < steps.length - 1 ? (
                <>
                  下一步
                  <ArrowRight size={14} />
                </>
              ) : (
                '开始使用'
              )}
            </button>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
