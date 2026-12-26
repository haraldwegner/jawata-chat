import { Component, Fragment, type ReactNode } from 'react';
import type { PageTransport } from '@jawata/chat-core/view';

/**
 * What the person sees when the chat could not be drawn (ledger 28i-C13-10): what stopped, and a Reload that draws the chat again from
 * the core, which holds the conversation, so nothing is lost. The core is told, so the host's log has it.
 */
export class PageFailed extends Component<{ transport: PageTransport; children?: ReactNode }, { error: string | null; attempt: number }> {
  override state = { error: null as string | null, attempt: 0 };

  static getDerivedStateFromError(error: unknown): { error: string } {
    return { error: error instanceof Error ? error.message : String(error) };
  }

  // The core is sent the message, then the first five lines of the component stack, so the host's log says which component broke (28i round 9).
  override componentDidCatch(error: unknown, errorInfo?: { componentStack?: string | null }): void {
    const message = error instanceof Error ? error.message : String(error);
    const stack = (errorInfo?.componentStack ?? '').split('\n').map((line) => line.trim()).filter((line) => line.length > 0).slice(0, 5);
    this.props.transport.send({ type: 'pageFailed', message: stack.length > 0 ? [message, ...stack].join('\n') : message });
  }

  override render(): ReactNode {
    if (this.state.error === null) { return <Fragment key={this.state.attempt}>{this.props.children}</Fragment>; }
    return (
      <div className="page-failed" role="alert">
        <p>The chat view stopped working: {this.state.error}</p>
        <button type="button" title="Draws the chat again from what the chat holds; the conversation is not lost."
          onClick={() => this.setState(s => ({ error: null, attempt: s.attempt + 1 }))}>Reload the chat view</button>
      </div>
    );
  }
}
