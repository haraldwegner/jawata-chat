import * as vscode from 'vscode';
import { candidatesAt, phraseAt, type Ask, type AskPhrase } from './commentCompletion';

// The editor side of the comment reply input: word candidates (completion) and the grey phrase (inline completion).
// `ask` returns null when there is no active session; then both answer nothing. `askPhrase` asks the whole phrase for the typed text.
export function registerCommentCompletion(
  ask: (before: string, prefix?: string) => Promise<{ candidates: string[]; phrase?: string }> | null,
  askPhrase: (typed: string) => Promise<unknown> | null,
): vscode.Disposable[] {
  const selector: vscode.DocumentSelector = { scheme: 'comment' };
  const answer: Ask = async (before, prefix) => {
    const reply = await ask(before, prefix);
    return reply ?? { candidates: [] };
  };
  const phraseAnswer: AskPhrase = async (typed) => (await askPhrase(typed)) ?? {};
  const completion = vscode.languages.registerCompletionItemProvider(selector, {
    async provideCompletionItems(document, position) {
      const words = await candidatesAt(document.getText(), document.offsetAt(position), answer);
      return words.map((word) => new vscode.CompletionItem(word, vscode.CompletionItemKind.Text));
    },
  });
  const inline = vscode.languages.registerInlineCompletionItemProvider(selector, {
    async provideInlineCompletionItems(document, position, _context, token) {
      const phrase = await phraseAt(document.getText(), document.offsetAt(position), phraseAnswer);
      if (token.isCancellationRequested) {
        return [];
      }
      if (phrase === '') {
        return [];
      }
      return [new vscode.InlineCompletionItem(phrase, new vscode.Range(position, position))];
    },
  });
  return [completion, inline];
}
