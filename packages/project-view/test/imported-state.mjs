// The format 2 state of the old import-found content: the frame is the parsed marked-two.json fixture, and the sprints, the
// found sprints and the record keys are those of the former import-found.json (format 1). Format 2 keys the old file lacked are
// empty: phases, deliverables and unplaced on a sprint and a found sprint; stages on a sprint; the old phases rows
// (phase, state) are not his phases (name, plan, approved), so they are left out; their phase and state become the document
// step rows (documentSteps) of each sprint. Invents no text.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

// The old phases rows (phase and state, from the old file) as document step rows: the document is the old file's empty text.
const steps = (rows) => rows.map(([documentStep, state]) => ({ documentStep, state, document: '', documentMissing: false }));

export function importedState() {
  const state = JSON.parse(readFileSync(join(here, 'fixtures', 'marked-two.json'), 'utf8'));
  state.fileState = 'plans kept on this machine only';
  state.plansFolder = null;
  state.pushState = { commit: '', reason: 'no plans repository handed over', state: 'not published' };
  state.releaseWordBindsTo = null;
  state.releases = [];
  state.closed = [];
  state.history = [];
  state.waitingForYou = [];
  state.run = { chat: null, mode: 'team', paused: false };
  state.sprints = [
    {
      audits: [
        {
          audited: '', baseline: '', checkpoint: '', counts: true,
          file: '/home/me/fixture/import-found/28i/R1-spec-audit.md', gate: 'RAW_SPEC', hireId: null,
          id: 'aud-28i-01', kind: 'imported', round: 1, signedAt: '2026-12-10T10:00:00Z', verdict: 'SIGN_OFF', awaitsSignature: false,
        },
        {
          audited: '', baseline: '', checkpoint: '', counts: true,
          file: null, gate: 'RAW_SPEC', hireId: 'hire-28i-07',
          id: 'aud-28i-02', kind: 'hire', round: 2, signedAt: null, verdict: 'SIGN_OFF', awaitsSignature: false,
        },
      ],
      cutFrom: '', deliverables: [], documentSteps: steps([['BRAINSTORM', 'DONE'], ['SPEC', 'DONE'], ['AUDIT', 'DONE']]), name: '28i', phases: [], stages: [], standing: 'open', unplaced: [], unread: [],
    },
    {
      audits: [
        {
          audited: '', baseline: '', checkpoint: '', counts: false,
          file: '/home/me/fixture/import-found/28h/R1-spec-audit.md', gate: 'RAW_SPEC', hireId: null,
          id: 'aud-28h-01', kind: 'imported', round: 1, signedAt: null, verdict: 'SIGN_OFF', awaitsSignature: true,
        },
        {
          audited: '', baseline: '', checkpoint: '', counts: false,
          file: '/home/me/fixture/import-found/28h/R2-spec-audit.md', gate: 'RAW_SPEC', hireId: null,
          id: 'aud-28h-02', kind: 'imported', round: 2, signedAt: null, verdict: 'REFUSE', awaitsSignature: true,
        },
      ],
      cutFrom: '', deliverables: [], documentSteps: steps([['BRAINSTORM', 'DONE'], ['SPEC', 'IN_PROGRESS'], ['AUDIT', 'IN_PROGRESS']]), name: '28h', phases: [], stages: [], standing: 'imported', unplaced: [], unread: [],
    },
    {
      cutFrom: '/home/me/fixture/import-found/start-up.md', deliverables: [], documentSteps: steps([['BRAINSTORM', 'DONE'], ['SPEC', 'DONE'], ['AUDIT', 'NOT_STARTED']]), name: '28g', phases: [], stages: [],
      standing: 'closed', unplaced: [], unread: ['old-notes.md'],
    },
  ];
  state.notInTheRecordYet = {
    count: 2,
    plans: [],
    sprints: [
      {
        deliverables: [],
        documents: {
          brainstorm: '', design: '', plan: '/home/me/fixture/import-found/28k/plan.md',
          raw: '/home/me/fixture/import-found/28k/raw.md', spec: '/home/me/fixture/import-found/28k/spec.md',
        },
        name: '28k', phases: [], progress: { entered: 4, passed: 1 }, stageCount: 3, unplaced: [], unread: [],
      },
      {
        deliverables: [],
        documents: { brainstorm: '', design: '', plan: '', raw: '/home/me/fixture/import-found/28l/raw.md', spec: '' },
        name: '28l', phases: [], progress: { entered: 0, passed: 0 }, stageCount: 1, unplaced: [], unread: ['raw.md'],
      },
    ],
  };
  return structuredClone(state);
}
