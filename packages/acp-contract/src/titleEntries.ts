/** One title entry of the plug contract: its command id and the words a plug shows for it. */
export interface TitleEntry {
  readonly id: string;
  readonly title: string;
}

/** The three title entries every plug declares once; each plug renders them in its own chrome. */
export const TITLE_ENTRIES: readonly TitleEntry[] = [
  { id: 'jawataChat.openPlansFolder', title: 'Open the plans folder' },
  { id: 'jawataChat.changePlansFolder', title: 'Change the plans folder…' },
  { id: 'jawataChat.openWorkflowFile', title: 'Open the workflow file' },
];
