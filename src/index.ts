// Library exports for consensus-code
// Use this for programmatic access to orchestrator functionality

// Types
export type {
	WorkflowPhase,
	PlanningStep,
	FirstImplementationStep,
	RefinementStep,
	FinalImplementationStep,
	WorkflowStep,
	AgentType,
	AgentResult,
	SessionState,
	Artifact,
	ArtifactType,
	OrchestratorConfig,
	StartOptions,
	ContinueOptions,
	AgentInvokeOptions,
	WorkflowContext,
	CheckpointInfo,
} from './types.js'

export { CHECKPOINTS, DEFAULT_CONFIG } from './types.js'

// State management
export {
	getStateDir,
	ensureOrchestratorDirs,
	createSession,
	saveState,
	loadState,
	setCurrentSession,
	getCurrentSessionId,
	getCurrentSession,
	listSessions,
	saveArtifact,
	loadArtifacts,
	getArtifactsByType,
	getLatestArtifact,
	saveLog,
	loadConfig,
	saveConfig,
	updateSessionStep,
	pauseSession,
	resumeSession,
	completeSession,
	abortSession,
	setSessionError,
	setClaudeSessionId,
} from './state.js'

// Workflow
export { runWorkflow } from './workflow.js'

// Agents
export { invokeClaude, invokeGemini, invokeCodex } from './agents/index.js'

// Prompts
export {
	createInitialPlanPrompt,
	createCritiquePrompt,
	createConsolidatePlanPrompt,
	createImplementPrompt,
	createCodeReviewPrompt,
	createRevisionPlanPrompt,
	createRefinePrompt,
	createFinalReviewPrompt,
	createFinalPlanPrompt,
	createFinalImplementPrompt,
	getGitDiffCommand,
	getStagedDiffCommand,
	getAllChangesCommand,
} from './prompts.js'

// Notifications
export {
	notifyCheckpoint,
	printStatus,
	printProgress,
	printAgentResult,
	printSessionInfo,
	printError,
	printSuccess,
	printWorkflowComplete,
	printDivider,
} from './notifications.js'
