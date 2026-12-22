import type { RequestPermissionRequest } from '@agentclientprotocol/sdk';

const NOTHING_TO_SHOW = 'A tool call with no name and no target: the agent sent nothing the chat can show';

const TARGET_KEYS = ['command', 'path', 'file_path', 'filePath', 'folder', 'pattern'] as const;

function nonEmpty(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/** The title of a permission card: the agent's own title when it says what is asked, else one built from the request. */
export function permissionTitle(request: RequestPermissionRequest): string {
  const sent = request.toolCall?.title?.trim() ?? '';
  if (sent !== '' && !sent.endsWith(':')) {
    return sent;
  }
  const raw = (request.toolCall?.rawInput ?? {}) as Record<string, unknown>;
  const name = nonEmpty(request.toolCall?.name);
  const action = nonEmpty(raw.action);
  let target: string | undefined;
  for (const key of TARGET_KEYS) {
    target = nonEmpty(raw[key]);
    if (target !== undefined) break;
  }
  if (target === undefined) {
    target = nonEmpty(request.toolCall?.locations?.[0]?.path);
  }
  if (name === undefined && action === undefined && target === undefined) {
    return NOTHING_TO_SHOW;
  }
  const head = (name ?? 'A tool call') + (action !== undefined ? ` ${action}` : '');
  return target !== undefined ? `${head}: ${target}` : head;
}
