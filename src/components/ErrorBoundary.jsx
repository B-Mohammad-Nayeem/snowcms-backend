import React from 'react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('[ErrorBoundary] Caught render error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-background text-text-1 p-8">
          <div className="glass-card p-10 rounded-3xl max-w-lg text-center border border-glass-border shadow-glow-danger">
            <div className="w-14 h-14 rounded-full bg-danger-bg flex items-center justify-center text-danger text-2xl mx-auto mb-4 border border-danger/30">
              !
            </div>
            <h2 className="text-xl font-light text-text-h mb-2">Something Went Wrong</h2>
            <p className="text-sm text-text-2 mb-4 leading-relaxed">
              An unexpected error occurred while rendering the application.
            </p>
            <code className="block text-xs text-danger font-mono bg-black/30 p-3 rounded-xl mb-6 text-left overflow-x-auto border border-danger/20">
              {this.state.error?.message || 'Unknown error'}
            </code>
            <button
              onClick={() => {
                this.setState({ hasError: false, error: null });
                window.location.href = '/';
              }}
              className="btn-primary px-6 py-3 rounded-xl text-sm font-medium cursor-pointer"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
