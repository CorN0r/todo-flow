import { Component, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[ErrorBoundary]', error.message, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;
      return (
        <div className="p-8 text-center">
          <div className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-[var(--signal-danger-soft)] mb-4">
            <span className="text-[var(--signal-danger)] text-lg font-semibold">!</span>
          </div>
          <h3 className="text-[14px] font-semibold text-[var(--ink-primary)] mb-1">出了点问题</h3>
          <p className="text-[12px] text-[var(--ink-tertiary)] mb-4 max-w-md mx-auto">
            {this.state.error?.message || '发生未知错误'}
          </p>
          <button
            onClick={() => this.setState({ hasError: false, error: null })}
            className="text-[12px] font-medium px-4 py-1.5 rounded-lg bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] transition-colors pressable"
          >
            Try again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
