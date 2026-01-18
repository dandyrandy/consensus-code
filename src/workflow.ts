import { execSync } from 'child_process'
import { invokeClaude, invokeGemini, invokeCodex } from './agents/index.js'
import {
	loadState,
	saveState,
	loadArtifacts,
	saveArtifact,
	getLatestArtifact,
	pauseSession,
	updateSessionStep,
	completeSession,
	setClaudeSessionId,
	setSessionError,
	loadConfig,
} from './state.js'
import {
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
} from './prompts.js'
import {
	notifyCheckpoint,
	printStatus,
	printProgress,
	printAgentResult,
	printDivider,
	printError,
	printWorkflowComplete,
} from './notifications.js'
import type {
	WorkflowContext,
} from './types.js'
import { CHECKPOINTS } from './types.js'

// Get current git diff
function getGitDiff(): string {
	try {
		return execSync('git diff HEAD', { encoding: 'utf-8', maxBuffer: 10 * 1024 * 1024 })
	} catch {
		return ''
	}
}

// Run workflow from current state
export async function runWorkflow(sessionId: string, userFeedback?: string): Promise<void> {
	const state = loadState(sessionId)
	if (!state) {
		printError('Session not found', sessionId)
		return
	}

	const config = loadConfig()
	const artifacts = loadArtifacts(sessionId)

	const context: WorkflowContext = {
		state,
		config,
		artifacts,
		gitDiff: getGitDiff(),
	}

	// Mark as running
	state.status = 'running'
	saveState(state)

	try {
		await executeStep(context, userFeedback)
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error)
		setSessionError(sessionId, message)
		printError('Workflow failed', message)
	}
}

// Execute the current step and continue until checkpoint or completion
async function executeStep(context: WorkflowContext, userFeedback?: string): Promise<void> {
	const { state } = context

	while (state.status === 'running') {
		printDivider()
		printProgress(`Phase: ${state.phase}, Step: ${state.step}`)

		switch (state.step) {
			// PHASE 1: PLANNING
			case 'claude-creates-plan':
				await stepClaudeCreatesPlan(context)
				break

			case 'parallel-critique':
				await stepParallelCritique(context)
				break

			case 'claude-consolidates':
				await stepClaudeConsolidates(context)
				break

			case 'checkpoint-1':
				await stepCheckpoint(context, 1)
				return // Stop execution at checkpoint

			// PHASE 2: FIRST IMPLEMENTATION
			case 'claude-implements':
				await stepClaudeImplements(context, userFeedback)
				userFeedback = undefined // Clear after use
				break

			case 'parallel-review':
				await stepParallelReview(context)
				break

			case 'claude-evaluates':
				await stepClaudeEvaluates(context, userFeedback)
				userFeedback = undefined
				break

			case 'checkpoint-2':
				await stepCheckpoint(context, 2)
				return

			// PHASE 3: REFINEMENT
			case 'claude-refines':
				await stepClaudeRefines(context, userFeedback)
				userFeedback = undefined
				break

			case 'parallel-final-review':
				await stepParallelFinalReview(context)
				break

			case 'claude-prepares-final':
				await stepClaudePreparesFinal(context, userFeedback)
				userFeedback = undefined
				break

			case 'checkpoint-3':
				await stepCheckpoint(context, 3)
				return

			// PHASE 4: FINAL
			case 'claude-final-implements':
				await stepClaudeFinalImplements(context, userFeedback)
				userFeedback = undefined
				break

			case 'complete':
				await stepComplete(context)
				return

			default:
				printError('Unknown step', state.step)
				return
		}

		// Reload state after each step (it may have been updated)
		const updatedState = loadState(state.id)
		if (!updatedState) {
			printError('Lost session state')
			return
		}
		context.state = updatedState
		context.artifacts = loadArtifacts(state.id)
		context.gitDiff = getGitDiff()
	}
}

// Step: Claude creates initial plan
async function stepClaudeCreatesPlan(context: WorkflowContext): Promise<void> {
	const { state, config } = context

	printProgress('Claude creating initial plan', 'claude')

	const prompt = createInitialPlanPrompt(state.taskDescription)
	const result = await invokeClaude(state.id, {
		prompt,
		timeoutMs: config.timeouts.planningMs,
	})

	printAgentResult('claude', result.success, result.durationMs)

	if (!result.success) {
		throw new Error(`Claude failed: ${result.error}`)
	}

	// Save Claude session ID for continuation
	if (result.sessionId) {
		setClaudeSessionId(state.id, result.sessionId)
	}

	// Save artifact
	saveArtifact(state.id, {
		type: 'initial-plan',
		agent: 'claude',
		content: result.output,
		createdAt: new Date().toISOString(),
		step: state.step,
	})

	// Advance to next step
	updateSessionStep(state.id, 'planning', 'parallel-critique')
}

// Step: Gemini and Codex critique in parallel
async function stepParallelCritique(context: WorkflowContext): Promise<void> {
	const { state, config } = context

	printProgress('Gemini and Codex critiquing plan (parallel)', 'gemini + codex')

	const initialPlan = getLatestArtifact(state.id, 'initial-plan')
	if (!initialPlan) {
		throw new Error('No initial plan found')
	}

	const geminiPrompt = createCritiquePrompt(state.taskDescription, initialPlan.content, 'gemini')
	const codexPrompt = createCritiquePrompt(state.taskDescription, initialPlan.content, 'codex')

	// Run in parallel
	const [geminiResult, codexResult] = await Promise.allSettled([
		invokeGemini(state.id, { prompt: geminiPrompt, timeoutMs: config.timeouts.reviewMs }, config),
		invokeCodex(state.id, { prompt: codexPrompt, timeoutMs: config.timeouts.reviewMs }, config),
	])

	// Process Gemini result
	if (geminiResult.status === 'fulfilled' && geminiResult.value.success) {
		printAgentResult('gemini', true, geminiResult.value.durationMs)
		saveArtifact(state.id, {
			type: 'critique',
			agent: 'gemini',
			content: geminiResult.value.output,
			createdAt: new Date().toISOString(),
			step: state.step,
		})
	} else {
		const error = geminiResult.status === 'rejected'
			? geminiResult.reason
			: geminiResult.value.error
		printAgentResult('gemini', false, 0)
		printStatus(`Gemini failed: ${error}`, 'warning')
	}

	// Process Codex result
	if (codexResult.status === 'fulfilled' && codexResult.value.success) {
		printAgentResult('codex', true, codexResult.value.durationMs)
		saveArtifact(state.id, {
			type: 'critique',
			agent: 'codex',
			content: codexResult.value.output,
			createdAt: new Date().toISOString(),
			step: state.step,
		})
	} else {
		const error = codexResult.status === 'rejected'
			? codexResult.reason
			: codexResult.value.error
		printAgentResult('codex', false, 0)
		printStatus(`Codex failed: ${error}`, 'warning')
	}

	// Continue if at least one succeeded
	const critiques = loadArtifacts(state.id).filter(a => a.type === 'critique')
	if (critiques.length === 0) {
		throw new Error('All critics failed - cannot proceed')
	}

	updateSessionStep(state.id, 'planning', 'claude-consolidates')
}

// Step: Claude consolidates critiques
async function stepClaudeConsolidates(context: WorkflowContext): Promise<void> {
	const { state, config } = context

	printProgress('Claude consolidating feedback', 'claude')

	const initialPlan = getLatestArtifact(state.id, 'initial-plan')
	const critiques = loadArtifacts(state.id).filter(a => a.type === 'critique')

	if (!initialPlan) {
		throw new Error('No initial plan found')
	}

	const prompt = createConsolidatePlanPrompt(
		state.taskDescription,
		initialPlan.content,
		critiques
	)

	const result = await invokeClaude(state.id, {
		prompt,
		timeoutMs: config.timeouts.planningMs,
		sessionId: state.claudeSessionId,
	})

	printAgentResult('claude', result.success, result.durationMs)

	if (!result.success) {
		throw new Error(`Claude failed: ${result.error}`)
	}

	if (result.sessionId) {
		setClaudeSessionId(state.id, result.sessionId)
	}

	saveArtifact(state.id, {
		type: 'consolidated-plan',
		agent: 'claude',
		content: result.output,
		createdAt: new Date().toISOString(),
		step: state.step,
	})

	updateSessionStep(state.id, 'planning', 'checkpoint-1')
}

// Step: Checkpoint (pause for user review)
async function stepCheckpoint(context: WorkflowContext, checkpointNum: 1 | 2 | 3): Promise<void> {
	const { state, config } = context

	const checkpoint = CHECKPOINTS[checkpointNum]

	pauseSession(state.id)
	await notifyCheckpoint(checkpoint, config, state.id)
}

// Step: Claude implements the plan
async function stepClaudeImplements(context: WorkflowContext, userFeedback?: string): Promise<void> {
	const { state, config } = context

	printProgress('Claude implementing plan', 'claude')

	const consolidatedPlan = getLatestArtifact(state.id, 'consolidated-plan')
	if (!consolidatedPlan) {
		throw new Error('No consolidated plan found')
	}

	const prompt = createImplementPrompt(
		state.taskDescription,
		consolidatedPlan.content,
		userFeedback
	)

	const result = await invokeClaude(state.id, {
		prompt,
		timeoutMs: config.timeouts.implementationMs,
		sessionId: state.claudeSessionId,
	})

	printAgentResult('claude', result.success, result.durationMs)

	if (!result.success) {
		throw new Error(`Claude failed: ${result.error}`)
	}

	if (result.sessionId) {
		setClaudeSessionId(state.id, result.sessionId)
	}

	// Save implementation summary
	saveArtifact(state.id, {
		type: 'implementation-diff',
		agent: 'claude',
		content: `## Implementation Summary\n\n${result.output}\n\n## Git Diff\n\`\`\`diff\n${getGitDiff()}\n\`\`\``,
		createdAt: new Date().toISOString(),
		step: state.step,
	})

	updateSessionStep(state.id, 'first-implementation', 'parallel-review')
}

// Step: Parallel code review
async function stepParallelReview(context: WorkflowContext): Promise<void> {
	const { state, config } = context

	printProgress('Gemini and Codex reviewing code (parallel)', 'gemini + codex')

	const consolidatedPlan = getLatestArtifact(state.id, 'consolidated-plan')
	const gitDiff = getGitDiff()

	if (!consolidatedPlan) {
		throw new Error('No consolidated plan found')
	}

	if (!gitDiff.trim()) {
		printStatus('No code changes detected - skipping reviews', 'warning')
		updateSessionStep(state.id, 'first-implementation', 'claude-evaluates')
		return
	}

	const geminiPrompt = createCodeReviewPrompt(
		state.taskDescription,
		consolidatedPlan.content,
		gitDiff,
		'gemini'
	)
	const codexPrompt = createCodeReviewPrompt(
		state.taskDescription,
		consolidatedPlan.content,
		gitDiff,
		'codex'
	)

	const [geminiResult, codexResult] = await Promise.allSettled([
		invokeGemini(state.id, { prompt: geminiPrompt, timeoutMs: config.timeouts.reviewMs }, config),
		invokeCodex(state.id, { prompt: codexPrompt, timeoutMs: config.timeouts.reviewMs }, config),
	])

	if (geminiResult.status === 'fulfilled' && geminiResult.value.success) {
		printAgentResult('gemini', true, geminiResult.value.durationMs)
		saveArtifact(state.id, {
			type: 'code-review',
			agent: 'gemini',
			content: geminiResult.value.output,
			createdAt: new Date().toISOString(),
			step: state.step,
		})
	} else {
		printAgentResult('gemini', false, 0)
	}

	if (codexResult.status === 'fulfilled' && codexResult.value.success) {
		printAgentResult('codex', true, codexResult.value.durationMs)
		saveArtifact(state.id, {
			type: 'code-review',
			agent: 'codex',
			content: codexResult.value.output,
			createdAt: new Date().toISOString(),
			step: state.step,
		})
	} else {
		printAgentResult('codex', false, 0)
	}

	updateSessionStep(state.id, 'first-implementation', 'claude-evaluates')
}

// Step: Claude evaluates reviews and creates revision plan
async function stepClaudeEvaluates(context: WorkflowContext, userFeedback?: string): Promise<void> {
	const { state, config } = context

	printProgress('Claude evaluating feedback', 'claude')

	const consolidatedPlan = getLatestArtifact(state.id, 'consolidated-plan')
	const reviews = loadArtifacts(state.id).filter(a => a.type === 'code-review')

	if (!consolidatedPlan) {
		throw new Error('No consolidated plan found')
	}

	const prompt = createRevisionPlanPrompt(
		state.taskDescription,
		consolidatedPlan.content,
		reviews,
		userFeedback
	)

	const result = await invokeClaude(state.id, {
		prompt,
		timeoutMs: config.timeouts.planningMs,
		sessionId: state.claudeSessionId,
	})

	printAgentResult('claude', result.success, result.durationMs)

	if (!result.success) {
		throw new Error(`Claude failed: ${result.error}`)
	}

	if (result.sessionId) {
		setClaudeSessionId(state.id, result.sessionId)
	}

	saveArtifact(state.id, {
		type: 'revision-plan',
		agent: 'claude',
		content: result.output,
		createdAt: new Date().toISOString(),
		step: state.step,
	})

	updateSessionStep(state.id, 'first-implementation', 'checkpoint-2')
}

// Step: Claude refines implementation
async function stepClaudeRefines(context: WorkflowContext, userFeedback?: string): Promise<void> {
	const { state, config } = context

	printProgress('Claude implementing refinements', 'claude')

	const revisionPlan = getLatestArtifact(state.id, 'revision-plan')
	if (!revisionPlan) {
		throw new Error('No revision plan found')
	}

	const prompt = createRefinePrompt(
		state.taskDescription,
		revisionPlan.content,
		userFeedback
	)

	const result = await invokeClaude(state.id, {
		prompt,
		timeoutMs: config.timeouts.implementationMs,
		sessionId: state.claudeSessionId,
	})

	printAgentResult('claude', result.success, result.durationMs)

	if (!result.success) {
		throw new Error(`Claude failed: ${result.error}`)
	}

	if (result.sessionId) {
		setClaudeSessionId(state.id, result.sessionId)
	}

	saveArtifact(state.id, {
		type: 'refinement-diff',
		agent: 'claude',
		content: `## Refinement Summary\n\n${result.output}\n\n## Git Diff\n\`\`\`diff\n${getGitDiff()}\n\`\`\``,
		createdAt: new Date().toISOString(),
		step: state.step,
	})

	updateSessionStep(state.id, 'refinement', 'parallel-final-review')
}

// Step: Parallel final review
async function stepParallelFinalReview(context: WorkflowContext): Promise<void> {
	const { state, config } = context

	printProgress('Gemini and Codex final review (parallel)', 'gemini + codex')

	const consolidatedPlan = getLatestArtifact(state.id, 'consolidated-plan')
	const previousReviews = loadArtifacts(state.id).filter(a => a.type === 'code-review')
	const gitDiff = getGitDiff()

	if (!consolidatedPlan) {
		throw new Error('No consolidated plan found')
	}

	const geminiPrompt = createFinalReviewPrompt(
		state.taskDescription,
		consolidatedPlan.content,
		gitDiff,
		previousReviews,
		'gemini'
	)
	const codexPrompt = createFinalReviewPrompt(
		state.taskDescription,
		consolidatedPlan.content,
		gitDiff,
		previousReviews,
		'codex'
	)

	const [geminiResult, codexResult] = await Promise.allSettled([
		invokeGemini(state.id, { prompt: geminiPrompt, timeoutMs: config.timeouts.reviewMs }, config),
		invokeCodex(state.id, { prompt: codexPrompt, timeoutMs: config.timeouts.reviewMs }, config),
	])

	if (geminiResult.status === 'fulfilled' && geminiResult.value.success) {
		printAgentResult('gemini', true, geminiResult.value.durationMs)
		saveArtifact(state.id, {
			type: 'final-review',
			agent: 'gemini',
			content: geminiResult.value.output,
			createdAt: new Date().toISOString(),
			step: state.step,
		})
	} else {
		printAgentResult('gemini', false, 0)
	}

	if (codexResult.status === 'fulfilled' && codexResult.value.success) {
		printAgentResult('codex', true, codexResult.value.durationMs)
		saveArtifact(state.id, {
			type: 'final-review',
			agent: 'codex',
			content: codexResult.value.output,
			createdAt: new Date().toISOString(),
			step: state.step,
		})
	} else {
		printAgentResult('codex', false, 0)
	}

	updateSessionStep(state.id, 'refinement', 'claude-prepares-final')
}

// Step: Claude prepares final plan
async function stepClaudePreparesFinal(context: WorkflowContext, userFeedback?: string): Promise<void> {
	const { state, config } = context

	printProgress('Claude preparing final plan', 'claude')

	const finalReviews = loadArtifacts(state.id).filter(a => a.type === 'final-review')

	const prompt = createFinalPlanPrompt(
		state.taskDescription,
		finalReviews,
		userFeedback
	)

	const result = await invokeClaude(state.id, {
		prompt,
		timeoutMs: config.timeouts.planningMs,
		sessionId: state.claudeSessionId,
	})

	printAgentResult('claude', result.success, result.durationMs)

	if (!result.success) {
		throw new Error(`Claude failed: ${result.error}`)
	}

	if (result.sessionId) {
		setClaudeSessionId(state.id, result.sessionId)
	}

	saveArtifact(state.id, {
		type: 'final-plan',
		agent: 'claude',
		content: result.output,
		createdAt: new Date().toISOString(),
		step: state.step,
	})

	updateSessionStep(state.id, 'refinement', 'checkpoint-3')
}

// Step: Claude final implementation
async function stepClaudeFinalImplements(context: WorkflowContext, userFeedback?: string): Promise<void> {
	const { state, config } = context

	printProgress('Claude completing final implementation', 'claude')

	const finalPlan = getLatestArtifact(state.id, 'final-plan')
	if (!finalPlan) {
		throw new Error('No final plan found')
	}

	const prompt = createFinalImplementPrompt(
		state.taskDescription,
		finalPlan.content,
		userFeedback
	)

	const result = await invokeClaude(state.id, {
		prompt,
		timeoutMs: config.timeouts.implementationMs,
		sessionId: state.claudeSessionId,
	})

	printAgentResult('claude', result.success, result.durationMs)

	if (!result.success) {
		throw new Error(`Claude failed: ${result.error}`)
	}

	if (result.sessionId) {
		setClaudeSessionId(state.id, result.sessionId)
	}

	saveArtifact(state.id, {
		type: 'final-diff',
		agent: 'claude',
		content: `## Final Implementation Summary\n\n${result.output}\n\n## Git Diff\n\`\`\`diff\n${getGitDiff()}\n\`\`\``,
		createdAt: new Date().toISOString(),
		step: state.step,
	})

	updateSessionStep(state.id, 'final-implementation', 'complete')
}

// Step: Complete workflow
async function stepComplete(context: WorkflowContext): Promise<void> {
	const { state } = context

	completeSession(state.id)
	printWorkflowComplete(state.id)
}
