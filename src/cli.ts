#!/usr/bin/env node

import { Command } from 'commander'
import {
	createSession,
	getCurrentSession,
	getCurrentSessionId,
	listSessions,
	loadState,
	resumeSession,
	abortSession,
	setCurrentSession,
	loadArtifacts,
	loadConfig,
	updateSessionStep,
	getStateDir,
} from './state.js'
import { runWorkflow } from './workflow.js'
import {
	printStatus,
	printSessionInfo,
	printError,
	printSuccess,
	printDivider,
} from './notifications.js'

const program = new Command()

program
	.name('orchestrate')
	.description('Multi-agent orchestrator for AI-assisted development')
	.version('1.0.0')

// Start a new orchestration session
program
	.command('start')
	.description('Start a new orchestration session')
	.argument('<task>', 'Task description')
	.action(async (task: string) => {
		// Check for existing active session
		const currentSession = getCurrentSession()
		if (currentSession && currentSession.status === 'running') {
			printError(
				'A session is already running',
				`Session ${currentSession.id} is in progress. Use 'orchestrate abort' to cancel it first.`
			)
			process.exit(1)
		}

		if (currentSession && currentSession.status === 'paused') {
			printError(
				'A session is paused at a checkpoint',
				`Session ${currentSession.id} is waiting for review. Use 'orchestrate continue' or 'orchestrate abort' first.`
			)
			process.exit(1)
		}

		printStatus('Starting new orchestration session', 'info')
		printDivider()

		const session = createSession(task)
		printStatus(`Session created: ${session.id}`, 'success')
		printStatus(`Task: ${task}`, 'info')
		printDivider()

		await runWorkflow(session.id)
	})

// Continue after a checkpoint
program
	.command('continue')
	.description('Continue workflow after a checkpoint')
	.option('-f, --feedback <feedback>', 'Provide feedback for the next phase')
	.action(async (options: { feedback?: string }) => {
		const sessionId = getCurrentSessionId()
		if (!sessionId) {
			printError('No active session', 'Use "orchestrate start <task>" to begin a new session.')
			process.exit(1)
		}

		const session = loadState(sessionId)
		if (!session) {
			printError('Session not found', sessionId)
			process.exit(1)
		}

		if (session.status === 'completed') {
			printError('Session already completed', 'Start a new session with "orchestrate start <task>"')
			process.exit(1)
		}

		if (session.status === 'aborted') {
			printError('Session was aborted', 'Start a new session with "orchestrate start <task>"')
			process.exit(1)
		}

		if (session.status === 'error') {
			printError('Session encountered an error', session.error || 'Unknown error')
			printStatus('You can try resuming with "orchestrate continue" or abort with "orchestrate abort"', 'info')
		}

		if (session.status !== 'paused' && session.status !== 'error') {
			printError('Session is not paused', `Current status: ${session.status}`)
			process.exit(1)
		}

		printStatus('Continuing orchestration session', 'info')
		if (options.feedback) {
			printStatus(`With feedback: ${options.feedback}`, 'info')
		}
		printDivider()

		// Advance past checkpoint
		advancePastCheckpoint(session)

		await runWorkflow(sessionId, options.feedback)
	})

// Show current status
program
	.command('status')
	.description('Show current session status')
	.action(() => {
		const session = getCurrentSession()
		if (!session) {
			printStatus('No active session', 'info')
			printStatus('Use "orchestrate start <task>" to begin.', 'info')
			return
		}

		printSessionInfo(session.id, session.phase, session.step, session.status)

		console.log('Task:', session.taskDescription)
		console.log('')

		if (session.error) {
			printError('Last error', session.error)
		}

		// Show artifacts summary
		const artifacts = loadArtifacts(session.id)
		if (artifacts.length > 0) {
			const stateDir = getStateDir()
			console.log('Artifacts:')
			const artifactTypes = [...new Set(artifacts.map(a => a.type))]
			for (const type of artifactTypes) {
				const count = artifacts.filter(a => a.type === type).length
				console.log(`  - ${type}: ${count}`)
			}
			console.log('')
			console.log(`View artifacts in: ${stateDir}/sessions/${session.id}/artifacts/`)
		}
	})

// List all sessions
program
	.command('list')
	.description('List all orchestration sessions')
	.action(() => {
		const sessions = listSessions()
		if (sessions.length === 0) {
			printStatus('No sessions found', 'info')
			return
		}

		const currentId = getCurrentSessionId()

		console.log('')
		console.log('Sessions:')
		console.log('')

		for (const session of sessions) {
			const current = session.id === currentId ? ' (current)' : ''
			const statusColor = getStatusColor(session.status)

			console.log(`  ${session.id}${current}`)
			console.log(`    Status: ${statusColor}${session.status}\x1b[0m`)
			console.log(`    Phase: ${session.phase} / ${session.step}`)
			console.log(`    Task: ${truncate(session.taskDescription, 50)}`)
			console.log(`    Updated: ${new Date(session.updatedAt).toLocaleString()}`)
			console.log('')
		}
	})

// Resume a specific session
program
	.command('resume')
	.description('Resume a specific session')
	.argument('<session-id>', 'Session ID to resume')
	.action(async (sessionId: string) => {
		const session = loadState(sessionId)
		if (!session) {
			printError('Session not found', sessionId)
			process.exit(1)
		}

		if (session.status === 'completed') {
			printError('Session already completed', 'Cannot resume a completed session.')
			process.exit(1)
		}

		// Check for existing current session
		const currentId = getCurrentSessionId()
		if (currentId && currentId !== sessionId) {
			const currentSession = loadState(currentId)
			if (currentSession && (currentSession.status === 'running' || currentSession.status === 'paused')) {
				printError(
					'Another session is active',
					`Session ${currentId} is ${currentSession.status}. Abort it first with "orchestrate abort".`
				)
				process.exit(1)
			}
		}

		setCurrentSession(sessionId)

		if (session.status === 'paused') {
			printStatus('Resuming paused session', 'info')
			printSessionInfo(session.id, session.phase, session.step, session.status)
			printStatus('Use "orchestrate continue" to proceed past the checkpoint.', 'info')
		} else {
			printStatus('Resuming session', 'info')
			resumeSession(sessionId)
			await runWorkflow(sessionId)
		}
	})

// Abort current session
program
	.command('abort')
	.description('Abort the current session')
	.action(() => {
		const sessionId = getCurrentSessionId()
		if (!sessionId) {
			printError('No active session', 'Nothing to abort.')
			process.exit(1)
		}

		const session = loadState(sessionId)
		if (!session) {
			printError('Session not found', sessionId)
			process.exit(1)
		}

		if (session.status === 'completed') {
			printStatus('Session was already completed', 'info')
			setCurrentSession(null)
			return
		}

		abortSession(sessionId, 'Aborted by user')
		printSuccess(`Session ${sessionId} aborted`)
	})

// Config command
program
	.command('config')
	.description('Show current configuration')
	.action(() => {
		const config = loadConfig()
		const stateDir = getStateDir()
		console.log('')
		console.log('Current Configuration:')
		console.log(JSON.stringify(config, null, 2))
		console.log('')
		console.log(`State directory: ${stateDir}`)
		console.log(`Config file: ${stateDir}/config.json`)
		console.log('')
	})

// Helper: Advance past checkpoint to next step
function advancePastCheckpoint(session: ReturnType<typeof loadState>): void {
	if (!session) return

	switch (session.step) {
		case 'checkpoint-1':
			updateSessionStep(session.id, 'first-implementation', 'claude-implements')
			break
		case 'checkpoint-2':
			updateSessionStep(session.id, 'refinement', 'claude-refines')
			break
		case 'checkpoint-3':
			updateSessionStep(session.id, 'final-implementation', 'claude-final-implements')
			break
	}

	resumeSession(session.id)
}

// Helper: Get ANSI color for status
function getStatusColor(status: string): string {
	const colors: Record<string, string> = {
		running: '\x1b[34m',
		paused: '\x1b[33m',
		completed: '\x1b[32m',
		aborted: '\x1b[31m',
		error: '\x1b[31m',
	}
	return colors[status] || ''
}

// Helper: Truncate string
function truncate(str: string, maxLength: number): string {
	if (str.length <= maxLength) return str
	return str.slice(0, maxLength - 3) + '...'
}

program.parse()
