// Workflow phases and steps
export type WorkflowPhase = 'planning' | 'first-implementation' | 'refinement' | 'final-implementation'

export type PlanningStep =
	| 'claude-creates-plan'
	| 'parallel-critique'
	| 'claude-consolidates'
	| 'checkpoint-1'

export type FirstImplementationStep =
	| 'claude-implements'
	| 'parallel-review'
	| 'claude-evaluates'
	| 'checkpoint-2'

export type RefinementStep =
	| 'claude-refines'
	| 'parallel-final-review'
	| 'claude-prepares-final'
	| 'checkpoint-3'

export type FinalImplementationStep = 'claude-final-implements' | 'complete'

export type WorkflowStep =
	| PlanningStep
	| FirstImplementationStep
	| RefinementStep
	| FinalImplementationStep

// Agent types
export type AgentType = 'claude' | 'gemini' | 'codex'

export interface AgentResult {
	agent: AgentType
	success: boolean
	output: string
	error?: string
	durationMs: number
	sessionId?: string // Claude session ID for continuation
}

// Session state
export interface SessionState {
	id: string
	taskDescription: string
	phase: WorkflowPhase
	step: WorkflowStep
	status: 'running' | 'paused' | 'completed' | 'aborted' | 'error'
	claudeSessionId?: string
	createdAt: string
	updatedAt: string
	checkpointFeedback?: string[]
	error?: string
}

// Artifacts stored during workflow
export interface Artifact {
	type: ArtifactType
	agent: AgentType
	content: string
	createdAt: string
	step: WorkflowStep
}

export type ArtifactType =
	| 'initial-plan'
	| 'critique'
	| 'consolidated-plan'
	| 'implementation-diff'
	| 'code-review'
	| 'revision-plan'
	| 'refinement-diff'
	| 'final-review'
	| 'final-plan'
	| 'final-diff'

// Configuration
export interface OrchestratorConfig {
	models: {
		claude: { default: string }
		gemini: { default: string }
		codex: { default: string }
	}
	notifications: {
		terminal: { bell: boolean }
		desktop: { enabled: boolean }
	}
	timeouts: {
		planningMs: number
		implementationMs: number
		reviewMs: number
	}
}

// CLI command options
export interface StartOptions {
	model?: string
}

export interface ContinueOptions {
	feedback?: string
}

// Agent invocation options
export interface AgentInvokeOptions {
	prompt: string
	timeoutMs?: number
	sessionId?: string // For Claude session continuation
}

// Workflow context passed between steps
export interface WorkflowContext {
	state: SessionState
	config: OrchestratorConfig
	artifacts: Artifact[]
	gitDiff?: string
}

// Checkpoint info for user display
export interface CheckpointInfo {
	checkpoint: 1 | 2 | 3
	phase: WorkflowPhase
	summary: string
	artifactsToReview: ArtifactType[]
}

export const CHECKPOINTS: Record<1 | 2 | 3, CheckpointInfo> = {
	1: {
		checkpoint: 1,
		phase: 'planning',
		summary: 'Review the consolidated implementation plan before Claude begins coding.',
		artifactsToReview: ['initial-plan', 'critique', 'consolidated-plan'],
	},
	2: {
		checkpoint: 2,
		phase: 'first-implementation',
		summary: 'Review code reviews and revision plan before Claude refines the implementation.',
		artifactsToReview: ['implementation-diff', 'code-review', 'revision-plan'],
	},
	3: {
		checkpoint: 3,
		phase: 'refinement',
		summary: 'Review final reviews and plan before Claude completes the implementation.',
		artifactsToReview: ['refinement-diff', 'final-review', 'final-plan'],
	},
}

// Default configuration
export const DEFAULT_CONFIG: OrchestratorConfig = {
	models: {
		claude: { default: 'claude-opus-4-5' },
		gemini: { default: 'gemini-2.5-pro' },
		codex: { default: 'o3' },
	},
	notifications: {
		terminal: { bell: true },
		desktop: { enabled: true },
	},
	timeouts: {
		planningMs: 300000,
		implementationMs: 600000,
		reviewMs: 180000,
	},
}
