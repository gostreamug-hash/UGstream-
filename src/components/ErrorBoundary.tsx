import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Unexpected display error.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('UGstream ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-neutral-50 dark:bg-[#0B0D11] text-neutral-900 dark:text-neutral-100 p-6">
          <div className="max-w-md w-full rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#13161D] p-6 text-center">
            <h1 className="text-xl font-semibold">Something went wrong</h1>
            <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
              Please reload UGstream to continue watching.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 px-5 py-2.5 rounded-xl bg-[#F5B324] text-[#0B0D11] text-sm font-semibold hover:bg-amber-400 transition-colors cursor-pointer"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
