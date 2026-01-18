import { spawn } from 'child_process'
import type { CheckpointInfo, OrchestratorConfig } from './types.js'
import { getStateDir } from './state.js'
import { join } from 'path'

// ANSI color codes for terminal output
const colors = {
	reset: '\x1b[0m',
	bold: '\x1b[1m',
	dim: '\x1b[2m',
	red: '\x1b[31m',
	green: '\x1b[32m',
	yellow: '\x1b[33m',
	blue: '\x1b[34m',
	magenta: '\x1b[35m',
	cyan: '\x1b[36m',
	white: '\x1b[37m',
	bgRed: '\x1b[41m',
	bgGreen: '\x1b[42m',
	bgYellow: '\x1b[43m',
	bgBlue: '\x1b[44m',
	bgMagenta: '\x1b[45m',
}

// Ring terminal bell
function terminalBell(): void {
	process.stdout.write('\x07')
}

// Send macOS desktop notification
async function macOSNotification(title: string, message: string): Promise<void> {
	return new Promise((resolve) => {
		const script = `display notification "${message.replace(/"/g, '\\"')}" with title "${title.replace(/"/g, '\\"')}" sound name "Glass"`

		const proc = spawn('osascript', ['-e', script])
		proc.on('close', () => resolve())
		proc.on('error', () => resolve())
	})
}

// Get the relative path for display (from cwd if possible)
function getDisplayPath(sessionId: string): string {
	const stateDir = getStateDir()
	const artifactsPath = join(stateDir, 'sessions', sessionId, 'artifacts')

	// If state dir is in cwd, show relative path
	if (stateDir.startsWith(process.cwd())) {
		return artifactsPath.replace(process.cwd() + '/', '')
	}

	// Otherwise show full path
	return artifactsPath
}

// Print a prominent checkpoint banner
function printCheckpointBanner(checkpoint: CheckpointInfo, sessionId?: string): void {
	const width = 60
	const border = '='.repeat(width)
	const innerWidth = width - 4

	console.log('')
	console.log(`${colors.bgMagenta}${colors.white}${border}${colors.reset}`)
	console.log(`${colors.bgMagenta}${colors.white}${'='.padEnd(innerWidth + 2, ' ')}==${colors.reset}`)

	const title = `CHECKPOINT ${checkpoint.checkpoint}`
	const titlePadding = Math.floor((innerWidth - title.length) / 2)
	console.log(`${colors.bgMagenta}${colors.white}== ${' '.repeat(titlePadding)}${title}${' '.repeat(innerWidth - titlePadding - title.length)} ==${colors.reset}`)

	console.log(`${colors.bgMagenta}${colors.white}${'='.padEnd(innerWidth + 2, ' ')}==${colors.reset}`)
	console.log(`${colors.bgMagenta}${colors.white}${border}${colors.reset}`)
	console.log('')

	console.log(`${colors.cyan}Phase:${colors.reset} ${checkpoint.phase}`)
	console.log(`${colors.cyan}Summary:${colors.reset} ${checkpoint.summary}`)
	console.log('')

	console.log(`${colors.yellow}Artifacts to review:${colors.reset}`)
	for (const artifact of checkpoint.artifactsToReview) {
		console.log(`  - ${artifact}`)
	}
	console.log('')

	console.log(`${colors.green}Next steps:${colors.reset}`)
	if (sessionId) {
		console.log(`  1. Review the artifacts in ${colors.dim}${getDisplayPath(sessionId)}${colors.reset}`)
	} else {
		console.log(`  1. Review the artifacts in the session artifacts directory`)
	}
	console.log(`  2. Run ${colors.bold}orchestrate continue${colors.reset} to proceed`)
	console.log(`  3. Or run ${colors.bold}orchestrate continue --feedback "your feedback"${colors.reset}`)
	console.log('')
}

// Notify user at checkpoint
export async function notifyCheckpoint(
	checkpoint: CheckpointInfo,
	config: OrchestratorConfig,
	sessionId?: string
): Promise<void> {
	// Print banner
	printCheckpointBanner(checkpoint, sessionId)

	// Terminal bell
	if (config.notifications.terminal.bell) {
		// Ring bell 3 times for emphasis
		terminalBell()
		await sleep(200)
		terminalBell()
		await sleep(200)
		terminalBell()
	}

	// Desktop notification (macOS)
	if (config.notifications.desktop.enabled && process.platform === 'darwin') {
		await macOSNotification(
			`Orchestrator: Checkpoint ${checkpoint.checkpoint}`,
			checkpoint.summary
		)
	}
}

// Print status message
export function printStatus(message: string, type: 'info' | 'success' | 'warning' | 'error' = 'info'): void {
	const prefixes = {
		info: `${colors.blue}[INFO]${colors.reset}`,
		success: `${colors.green}[OK]${colors.reset}`,
		warning: `${colors.yellow}[WARN]${colors.reset}`,
		error: `${colors.red}[ERROR]${colors.reset}`,
	}

	console.log(`${prefixes[type]} ${message}`)
}

// Print progress update
export function printProgress(step: string, agent?: string): void {
	const agentStr = agent ? ` ${colors.dim}(${agent})${colors.reset}` : ''
	console.log(`${colors.cyan}>>>${colors.reset} ${step}${agentStr}`)
}

// Print agent result
export function printAgentResult(agent: string, success: boolean, durationMs: number): void {
	const status = success
		? `${colors.green}completed${colors.reset}`
		: `${colors.red}failed${colors.reset}`

	const duration = `${colors.dim}(${(durationMs / 1000).toFixed(1)}s)${colors.reset}`

	console.log(`    ${colors.magenta}${agent}${colors.reset}: ${status} ${duration}`)
}

// Print session info
export function printSessionInfo(
	sessionId: string,
	phase: string,
	step: string,
	status: string
): void {
	console.log('')
	console.log(`${colors.bold}Session:${colors.reset} ${colors.dim}${sessionId}${colors.reset}`)
	console.log(`${colors.bold}Phase:${colors.reset}   ${phase}`)
	console.log(`${colors.bold}Step:${colors.reset}    ${step}`)
	console.log(`${colors.bold}Status:${colors.reset}  ${formatStatus(status)}`)
	console.log('')
}

// Format status with color
function formatStatus(status: string): string {
	const statusColors: Record<string, string> = {
		running: colors.blue,
		paused: colors.yellow,
		completed: colors.green,
		aborted: colors.red,
		error: colors.red,
	}

	const color = statusColors[status] || colors.white
	return `${color}${status}${colors.reset}`
}

// Print error with details
export function printError(message: string, details?: string): void {
	console.log('')
	console.log(`${colors.bgRed}${colors.white} ERROR ${colors.reset} ${message}`)
	if (details) {
		console.log(`${colors.dim}${details}${colors.reset}`)
	}
	console.log('')
}

// Print success message
export function printSuccess(message: string): void {
	console.log('')
	console.log(`${colors.bgGreen}${colors.white} SUCCESS ${colors.reset} ${message}`)
	console.log('')
}

// Print workflow completion
export function printWorkflowComplete(sessionId: string): void {
	const width = 50
	const border = '*'.repeat(width)

	console.log('')
	console.log(`${colors.green}${border}${colors.reset}`)
	console.log(`${colors.green}*${colors.reset}${' '.repeat(width - 2)}${colors.green}*${colors.reset}`)

	const title = 'WORKFLOW COMPLETE'
	const padding = Math.floor((width - 2 - title.length) / 2)
	console.log(`${colors.green}*${colors.reset}${' '.repeat(padding)}${colors.bold}${title}${colors.reset}${' '.repeat(width - 2 - padding - title.length)}${colors.green}*${colors.reset}`)

	console.log(`${colors.green}*${colors.reset}${' '.repeat(width - 2)}${colors.green}*${colors.reset}`)
	console.log(`${colors.green}${border}${colors.reset}`)
	console.log('')
	console.log(`Session: ${colors.dim}${sessionId}${colors.reset}`)
	console.log('')
	console.log('All changes have been implemented and reviewed.')
	console.log(`Review final artifacts in: ${colors.dim}${getDisplayPath(sessionId)}${colors.reset}`)
	console.log('')
}

// Print a horizontal rule
export function printDivider(): void {
	console.log(`${colors.dim}${'─'.repeat(60)}${colors.reset}`)
}

// Helper to sleep
function sleep(ms: number): Promise<void> {
	return new Promise(resolve => setTimeout(resolve, ms))
}
