import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, unlinkSync } from 'fs'
import { join } from 'path'
import { randomUUID } from 'crypto'
import type {
	Artifact,
	OrchestratorConfig,
	SessionState,
	WorkflowPhase,
	WorkflowStep,
} from './types.js'
import { DEFAULT_CONFIG } from './types.js'

const ORCHESTRATOR_DIR = '.consensus-code'
const SESSIONS_DIR = 'sessions'
const CURRENT_SESSION_FILE = 'current-session'
const CONFIG_FILE = 'config.json'

// Get the state directory - configurable via env, project-local, or user home
export function getStateDir(): string {
	// Priority 1: Environment variable
	if (process.env.CONSENSUS_CODE_HOME) {
		return process.env.CONSENSUS_CODE_HOME
	}

	// Priority 2: Project-local directory (if it exists)
	const localDir = join(process.cwd(), ORCHESTRATOR_DIR)
	if (existsSync(localDir)) {
		return localDir
	}

	// Priority 3: User home directory
	const homeDir = process.env.HOME || process.env.USERPROFILE || ''
	if (homeDir) {
		return join(homeDir, ORCHESTRATOR_DIR)
	}

	// Fallback: Current working directory
	return localDir
}

// Get the orchestrator root directory (alias for getStateDir for backwards compat)
function getOrchestratorDir(): string {
	return getStateDir()
}

// Ensure orchestrator directories exist
export function ensureOrchestratorDirs(): void {
	const baseDir = getOrchestratorDir()
	const sessionsDir = join(baseDir, SESSIONS_DIR)

	if (!existsSync(baseDir)) {
		mkdirSync(baseDir, { recursive: true })
	}
	if (!existsSync(sessionsDir)) {
		mkdirSync(sessionsDir, { recursive: true })
	}
}

// Get session directory path
function getSessionDir(sessionId: string): string {
	return join(getOrchestratorDir(), SESSIONS_DIR, sessionId)
}

// Create a new session
export function createSession(taskDescription: string): SessionState {
	ensureOrchestratorDirs()

	const sessionId = randomUUID()
	const sessionDir = getSessionDir(sessionId)
	const artifactsDir = join(sessionDir, 'artifacts')
	const logsDir = join(sessionDir, 'logs')

	mkdirSync(sessionDir, { recursive: true })
	mkdirSync(artifactsDir, { recursive: true })
	mkdirSync(logsDir, { recursive: true })

	const now = new Date().toISOString()
	const state: SessionState = {
		id: sessionId,
		taskDescription,
		phase: 'planning',
		step: 'claude-creates-plan',
		status: 'running',
		createdAt: now,
		updatedAt: now,
	}

	saveState(state)
	setCurrentSession(sessionId)

	return state
}

// Save session state
export function saveState(state: SessionState): void {
	const sessionDir = getSessionDir(state.id)
	if (!existsSync(sessionDir)) {
		mkdirSync(sessionDir, { recursive: true })
	}

	state.updatedAt = new Date().toISOString()
	const statePath = join(sessionDir, 'state.json')
	writeFileSync(statePath, JSON.stringify(state, null, 2))
}

// Load session state
export function loadState(sessionId: string): SessionState | null {
	const statePath = join(getSessionDir(sessionId), 'state.json')
	if (!existsSync(statePath)) {
		return null
	}

	try {
		const content = readFileSync(statePath, 'utf-8')
		return JSON.parse(content) as SessionState
	} catch {
		return null
	}
}

// Set current session ID
export function setCurrentSession(sessionId: string | null): void {
	const filePath = join(getOrchestratorDir(), CURRENT_SESSION_FILE)
	if (sessionId === null) {
		if (existsSync(filePath)) {
			unlinkSync(filePath)
		}
	} else {
		ensureOrchestratorDirs()
		writeFileSync(filePath, sessionId)
	}
}

// Get current session ID
export function getCurrentSessionId(): string | null {
	const filePath = join(getOrchestratorDir(), CURRENT_SESSION_FILE)
	if (!existsSync(filePath)) {
		return null
	}

	try {
		return readFileSync(filePath, 'utf-8').trim()
	} catch {
		return null
	}
}

// Get current session state
export function getCurrentSession(): SessionState | null {
	const sessionId = getCurrentSessionId()
	if (!sessionId) {
		return null
	}
	return loadState(sessionId)
}

// List all sessions
export function listSessions(): SessionState[] {
	const sessionsDir = join(getOrchestratorDir(), SESSIONS_DIR)
	if (!existsSync(sessionsDir)) {
		return []
	}

	const sessions: SessionState[] = []
	const sessionDirs = readdirSync(sessionsDir)

	for (const dir of sessionDirs) {
		const state = loadState(dir)
		if (state) {
			sessions.push(state)
		}
	}

	// Sort by updatedAt descending
	return sessions.sort((a, b) =>
		new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
	)
}

// Save artifact
export function saveArtifact(sessionId: string, artifact: Artifact): void {
	const artifactsDir = join(getSessionDir(sessionId), 'artifacts')
	if (!existsSync(artifactsDir)) {
		mkdirSync(artifactsDir, { recursive: true })
	}

	// Load existing artifacts
	const artifacts = loadArtifacts(sessionId)
	artifacts.push(artifact)

	const artifactsPath = join(artifactsDir, 'artifacts.json')
	writeFileSync(artifactsPath, JSON.stringify(artifacts, null, 2))

	// Also save individual artifact for easy reading
	const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
	const filename = `${artifact.step}_${artifact.agent}_${timestamp}.md`
	const individualPath = join(artifactsDir, filename)
	writeFileSync(individualPath, artifact.content)
}

// Load all artifacts for a session
export function loadArtifacts(sessionId: string): Artifact[] {
	const artifactsPath = join(getSessionDir(sessionId), 'artifacts', 'artifacts.json')
	if (!existsSync(artifactsPath)) {
		return []
	}

	try {
		const content = readFileSync(artifactsPath, 'utf-8')
		return JSON.parse(content) as Artifact[]
	} catch {
		return []
	}
}

// Get artifacts by type
export function getArtifactsByType(sessionId: string, type: Artifact['type']): Artifact[] {
	const artifacts = loadArtifacts(sessionId)
	return artifacts.filter(a => a.type === type)
}

// Get latest artifact by type
export function getLatestArtifact(sessionId: string, type: Artifact['type']): Artifact | null {
	const artifacts = getArtifactsByType(sessionId, type)
	if (artifacts.length === 0) {
		return null
	}
	return artifacts[artifacts.length - 1]
}

// Save log entry
export function saveLog(sessionId: string, agent: string, content: string): void {
	const logsDir = join(getSessionDir(sessionId), 'logs')
	if (!existsSync(logsDir)) {
		mkdirSync(logsDir, { recursive: true })
	}

	const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
	const filename = `${agent}_${timestamp}.log`
	const logPath = join(logsDir, filename)
	writeFileSync(logPath, content)
}

// Load or create config
export function loadConfig(): OrchestratorConfig {
	ensureOrchestratorDirs()
	const configPath = join(getOrchestratorDir(), CONFIG_FILE)

	if (!existsSync(configPath)) {
		saveConfig(DEFAULT_CONFIG)
		return DEFAULT_CONFIG
	}

	try {
		const content = readFileSync(configPath, 'utf-8')
		return JSON.parse(content) as OrchestratorConfig
	} catch {
		return DEFAULT_CONFIG
	}
}

// Save config
export function saveConfig(config: OrchestratorConfig): void {
	ensureOrchestratorDirs()
	const configPath = join(getOrchestratorDir(), CONFIG_FILE)
	writeFileSync(configPath, JSON.stringify(config, null, 2))
}

// Update session step
export function updateSessionStep(
	sessionId: string,
	phase: WorkflowPhase,
	step: WorkflowStep
): SessionState | null {
	const state = loadState(sessionId)
	if (!state) {
		return null
	}

	state.phase = phase
	state.step = step
	saveState(state)
	return state
}

// Pause session at checkpoint
export function pauseSession(sessionId: string, checkpointFeedback?: string): SessionState | null {
	const state = loadState(sessionId)
	if (!state) {
		return null
	}

	state.status = 'paused'
	if (checkpointFeedback) {
		state.checkpointFeedback = state.checkpointFeedback || []
		state.checkpointFeedback.push(checkpointFeedback)
	}
	saveState(state)
	return state
}

// Resume session
export function resumeSession(sessionId: string): SessionState | null {
	const state = loadState(sessionId)
	if (!state) {
		return null
	}

	state.status = 'running'
	saveState(state)
	return state
}

// Complete session
export function completeSession(sessionId: string): SessionState | null {
	const state = loadState(sessionId)
	if (!state) {
		return null
	}

	state.status = 'completed'
	state.phase = 'final-implementation'
	state.step = 'complete'
	saveState(state)
	setCurrentSession(null)
	return state
}

// Abort session
export function abortSession(sessionId: string, error?: string): SessionState | null {
	const state = loadState(sessionId)
	if (!state) {
		return null
	}

	state.status = 'aborted'
	if (error) {
		state.error = error
	}
	saveState(state)
	setCurrentSession(null)
	return state
}

// Set session error
export function setSessionError(sessionId: string, error: string): SessionState | null {
	const state = loadState(sessionId)
	if (!state) {
		return null
	}

	state.status = 'error'
	state.error = error
	saveState(state)
	return state
}

// Store Claude session ID for continuation
export function setClaudeSessionId(sessionId: string, claudeSessionId: string): void {
	const state = loadState(sessionId)
	if (state) {
		state.claudeSessionId = claudeSessionId
		saveState(state)
	}
}
