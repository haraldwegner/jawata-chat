/**
 * What a page needs of the core, and nothing else: the contract between the core and a view (messages, intents, the transport), and the
 * pure fold that turns messages into what the view shows. No agent, no SDK connection, no process. A view imports this entry
 * (`@jawata/chat-core/view`), so that a bundler that does not drop what is unused still ships none of the core's machinery to the page.
 */
export * from './view.js';
export { agentRows, firstWords, type AgentRows, type DoneGroup, type EarlierRun } from './agent-rows.js';
export { initialViewState, reduce, activityLine, isWorking, callSignal, everRan, workingTree, latestTeam, latestAttempts, type ViewState, type PartView, type ToolCallView, type Activity, type HireView, type ToolUseView, type ProposalView, type JawataAnswer, type HireFacts } from './view-state.js';
export { MODE_OPTION, modeOf } from './mode.js';
