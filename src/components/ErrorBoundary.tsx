import { Component, type ErrorInfo, type ReactNode } from "react";
import { captureError } from "@/lib/monitoring";

interface Props {
  children: ReactNode;
  inline?: boolean;
  onReset?: () => void;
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

  private handleRecover = () => {
    this.setState({ hasError: false });
    if (this.props.onReset) {
      this.props.onReset();
    } else {
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          className={
            this.props.inline
              ? "p-6 flex items-center justify-center"
              : "min-h-screen bg-canvas flex items-center justify-center p-6"
          }
        >
          <div className="max-w-md w-full bg-surface border border-border rounded-2xl p-6 space-y-3 shadow-md">
            <h2 className="text-lg font-bold text-ink">
              Something went wrong
            </h2>
            <p className="text-xs text-ink-secondary">
              An unexpected error was safely isolated and logged without losing your POS data. Click below to recover cleanly.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={this.handleRecover}
                className="px-4 py-2 rounded-lg bg-primary text-white text-xs font-semibold cursor-pointer"
              >
                {this.props.onReset ? "Recover module" : "Reload POS workspace"}
              </button>
              {this.props.onReset && (
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="px-4 py-2 rounded-lg border border-border bg-surface text-ink-secondary text-xs font-semibold cursor-pointer"
                >
                  Reload window
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
