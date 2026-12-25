import * as vscode from 'vscode';
import { noticeSeatsReleasedBy, type HireCard, type SessionManager } from '@jawata/chat-core';

const CHANGES = ['agent-connected', 'agent-disconnected', 'active-session-changed', 'agent-closed'] as const;

/** The longest the item's text gets; the whole reason is in the mouseover. */
const LONGEST = 120;

/**
 * The words of the status bar item and of its mouseover. The item carries no icon of its own: a built-in icon is a generic robot, which says
 * nothing about jawata, and an icon of ours needs its own icon font. Only the failed state keeps the built-in error mark, because it is a warning.
 * A failure says which agent could not be loaded and why: the newest on the item, all of them in the mouseover.
 *
 * @public the editor test (src/test/status-bar.test.ts) calls it to check the words; the production check of unused exports does not read tests
 */
export function statusLine(failed: boolean, agentName: string | undefined, why: string[] = []): { text: string; tooltip: string } {
  if (failed) {
    const latest = why.at(-1);
    if (latest === undefined) {
      return { text: '$(error) jawata chat: error', tooltip: 'The agent reported an error; the log has it. Click to connect again.' };
    }
    const line = `$(error) jawata chat: ${latest.replace(/\s+/g, ' ')}`;
    return {
      text: line.length > LONGEST ? `${line.slice(0, LONGEST - 1)}…` : line,
      tooltip: `${why.join('\n\n')}\n\nThe log has more. Click to connect again.`,
    };
  }
  if (agentName) {
    return { text: `jawata chat: ${agentName}`, tooltip: `Connected to ${agentName}` };
  }
  return { text: 'jawata chat: not connected', tooltip: 'Click to connect to the agent set in jawataChat.agent' };
}

/** The part of a status bar item this writes; a test passes its own to read the words back. */
type Item = Pick<vscode.StatusBarItem, 'text' | 'tooltip' | 'command' | 'backgroundColor' | 'show' | 'dispose'>;

/** The close control beside the item: shown only while a notice shows, and it takes every notice away. */
type CloseItem = Pick<vscode.StatusBarItem, 'text' | 'tooltip' | 'command' | 'show' | 'hide' | 'dispose'>;

/** One item in the status bar: who the chat is connected to, or that it is not, or which agent could not be loaded and why. */
export class StatusBar implements vscode.Disposable {
  /** The agent process that failed to run, until an agent connects. */
  private processFailure: string | undefined;
  /** An open the agent did not answer in time, until the person writes again: the replacement session must not take it away. */
  private openFailure: string | undefined;
  /** What the engine could not load, by session and agent, until it loads again or the engine is gone. The newest is last. */
  private readonly notLoaded = new Map<string, string>();
  /** The hire cards seen, per session and by plan, the newest of each: what the notice rule (8f) reads to decide what a card releases. */
  private readonly hires = new Map<string, Map<string, HireCard>>();

  constructor(
    private readonly sessions: SessionManager,
    private readonly item: Item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100),
    private readonly closeItem: CloseItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 99),
  ) {
    this.item.command = 'jawataChat.connectAgent';
    this.closeItem.text = '$(close)';
    this.closeItem.tooltip = 'Close this notice';
    this.closeItem.command = 'jawataChat.closeStatusNotice';
    for (const event of CHANGES) {
      sessions.on(event, () => {
        if (event === 'agent-connected') { this.processFailure = undefined; }
        if (event !== 'active-session-changed') { this.notLoaded.clear(); }
        this.show();
      });
    }
    sessions.on('agent-error', (_agentId, error) => {
      this.processFailure = `the agent: ${error.message}`;
      this.show();
    });
    sessions.on('open-timeout', why => {
      this.openFailure = `the agent: ${why}`;
      this.show();
    });
    sessions.on('prompted', () => {
      if (this.openFailure) {
        this.openFailure = undefined;
        this.show();
      }
    });
    sessions.on('hire-card', (sessionId, card) => {
      // A notice leaves with its hire (ruling 42): the cards seen before this one decide what this one releases.
      const bySession = this.hires.get(sessionId) ?? new Map<string, HireCard>();
      for (const seat of noticeSeatsReleasedBy(card, [...bySession.values()])) { this.notLoaded.delete(`${sessionId}/${seat}`); }
      bySession.set(card.planId, card);
      this.hires.set(sessionId, bySession);
      this.show();
    });
    sessions.on('load-error', (sessionId, agent, why) => {
      const key = `${sessionId}/${agent}`;
      this.notLoaded.delete(key);
      if (why) { this.notLoaded.set(key, agent === 'main' ? `main: ${why}` : why); }
      this.show();
    });
    this.show();
  }

  private show(): void {
    const why = [...(this.processFailure ? [this.processFailure] : []), ...(this.openFailure ? [this.openFailure] : []), ...this.notLoaded.values()];
    const line = statusLine(why.length > 0, this.sessions.getActiveSession()?.agentDisplayName, why);
    this.item.text = line.text;
    this.item.tooltip = line.tooltip;
    this.item.backgroundColor = why.length > 0 ? new vscode.ThemeColor('statusBarItem.errorBackground') : undefined;
    this.item.show();
    if (why.length > 0) { this.closeItem.show(); } else { this.closeItem.hide(); }
  }

  /** Takes every notice away at once (the person's close control): the agents' notices clear, and the bar shows what is left. */
  public close(): void {
    this.notLoaded.clear();
    this.show();
  }

  dispose(): void {
    this.item.dispose();
    this.closeItem.dispose();
  }
}
