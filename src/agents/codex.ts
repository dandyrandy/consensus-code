import { spawn } from 'child_process'
import type { AgentInvokeOptions, AgentResult, OrchestratorConfig } from '../types.js'
import { saveLog } from '../state.js'

export async function invokeCodex(
	sessionId: string,
	options: AgentInvokeOptions,
	config: OrchestratorConfig
): Promise<AgentResult> {
	const startTime = Date.now()

	const model = config.models.codex.default
	const args = [
		'exec',
		'--model', model,
		options.prompt,
	]

	return new Promise((resolve) => {
		let stdout = ''
		let stderr = ''

		const proc = spawn('codex', args, {
			cwd: process.cwd(),
			env: process.env,
			stdio: ['pipe', 'pipe', 'pipe'],
		})

		// Set timeout if provided
		let timeoutId: NodeJS.Timeout | undefined
		if (options.timeoutMs) {
			timeoutId = setTimeout(() => {
				proc.kill('SIGTERM')
			}, options.timeoutMs)
		}

		proc.stdout.on('data', (data) => {
			stdout += data.toString()
		})

		proc.stderr.on('data', (data) => {
			stderr += data.toString()
		})

		proc.on('close', (code) => {
			if (timeoutId) {
				clearTimeout(timeoutId)
			}

			const durationMs = Date.now() - startTime

			// Save logs
			saveLog(sessionId, 'codex', `STDOUT:\n${stdout}\n\nSTDERR:\n${stderr}`)

			if (code !== 0) {
				resolve({
					agent: 'codex',
					success: false,
					output: '',
					error: stderr || `Codex exited with code ${code}`,
					durationMs,
				})
				return
			}

			// Codex outputs plain text
			resolve({
				agent: 'codex',
				success: true,
				output: stdout.trim(),
				durationMs,
			})
		})

		proc.on('error', (err) => {
			if (timeoutId) {
				clearTimeout(timeoutId)
			}

			resolve({
				agent: 'codex',
				success: false,
				output: '',
				error: `Failed to spawn Codex: ${err.message}`,
				durationMs: Date.now() - startTime,
			})
		})
	})
}
