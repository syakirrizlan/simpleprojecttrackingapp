import { Component, type ErrorInfo, type ReactNode } from "react";
import { Link } from "react-router-dom";

interface State { error: Error | null }

/** Keeps the sidebar usable if a page fails to render (for example after importing bad data). */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey: string }, State> {
  state: State = { error: null };
  static getDerivedStateFromError(error: Error): State { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error(error, info.componentStack); }
  componentDidUpdate(prev: { resetKey: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="empty" role="alert">
        <b>This page could not be shown</b>
        <p>{this.state.error.message}</p>
        <p>Your data is still saved. <Link to="/settings">Open Settings</Link> to export or restore a backup.</p>
      </div>
    );
  }
}
