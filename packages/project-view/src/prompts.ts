/** The text the empty page sends to the chat for importing the sprints the plans folder already holds. */
export const IMPORT_PROMPT = 'Import the existing sprints of this project: list every sprint folder in the plans folder that holds a working document, and call the project tool (action sprint_found) once for each sprint. For 28h-bugfixes, 28i and 28k pass its stages, audits and sign-offs; for an older sprint pass its documents only. Name every document you could not read.';

/** The text the empty page sends to the chat for setting the project up: the chat's own /setup command. */
export const SET_UP_PROMPT = '/setup';

/** The text the empty page sends to the chat for writing a start-up document and cutting it into sprints. */
export const STARTUP_PROMPT = 'Write a start-up document with me: ask me what the project is to do and which sprints it needs, write the document, then cut it into sprints with the project tool (action sprint_add, startupDocument = the path of the document), one call for each sprint it names.';
