import { Component, type ErrorInfo, type ReactNode } from "react";
import { captureError } from "@/lib/monitoring";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    captureError(error, `ErrorBoundary:${info.componentStack?.slice(0, 80) ?? ""}`);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-surface border border-border rounded-2xl p-6 space-y-3 shadow-md">
            <h2 className="text-lg font-bold text-ink">
              Something went wrong
            </h2>
            <p className="text-xs text-ink-secondary">
              An unexpected error occurred and was logged securely. No internal diagnostic details are shown here. Please reload the POS workspace to continue.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-lg bg-primary text-white text-xs font-semibold cursor-pointer"
            >
              Reload POS workspace
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
