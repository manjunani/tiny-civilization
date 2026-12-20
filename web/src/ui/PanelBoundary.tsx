import { Component, type ErrorInfo, type ReactNode } from "react";
import { Icon } from "./Icon";

interface PanelBoundaryProps {
  title: string;
  onClose(): void;
  children: ReactNode;
}

interface PanelBoundaryState {
  error: Error | null;
}

export class PanelBoundary extends Component<PanelBoundaryProps, PanelBoundaryState> {
  override state: PanelBoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): PanelBoundaryState {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`${this.props.title} failed`, error, info.componentStack);
  }

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <PanelShell title={this.props.title} onClose={this.props.onClose}>
        <div className="panel-state panel-state--error" role="alert">
          <p>{this.props.title} could not open: {error.message}</p>
          <p className="hint">The world keeps running behind this page. A newer version of the site may have been published since this tab loaded; reloading picks it up.</p>
          <div className="panel-state__actions">
            <button type="button" className="btn btn--small" onClick={() => this.setState({ error: null })}>
              Try again
            </button>
            <button type="button" className="btn btn--small" onClick={() => window.location.reload()}>
              Reload the page
            </button>
          </div>
        </div>
      </PanelShell>
    );
  }
}

export function PanelShell({ title, onClose, children }: { title: string; onClose(): void; children: ReactNode }) {
  return (
    <div className="lab-workspace panel-shell" role="region" aria-label={title}>
      <header className="lab-workspace__bar">
        <button type="button" className="btn btn--icon-text" onClick={onClose} autoFocus>
          <Icon name="back" />
          <span>Back to world</span>
        </button>
        <h1 className="lab-workspace__title">{title}</h1>
      </header>
      {children}
    </div>
  );
}

export function PanelLoading({ title, onClose }: { title: string; onClose(): void }) {
  return (
    <PanelShell title={title} onClose={onClose}>
      <p className="panel-state" role="status">
        Opening {title.toLowerCase()}…
      </p>
    </PanelShell>
  );
}
