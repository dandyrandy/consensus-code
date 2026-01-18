import { spawn } from 'child_process'
import type { AgentInvokeOptions, AgentResult, OrchestratorConfig } from '../types.js'
import { saveLog } from '../state.js'

interface GeminiJsonOutput {
	response?: string
	error?: string
}

export async function invokeGemini(
	sessionId: string,
	options: AgentInvokeOptions,
	config: OrchestratorConfig
): Promise<AgentResult> {
	const startTime = Date.now()

	const model = config.models.gemini.default
	const args = [
		'--model', model,
		'--output-format', 'json',
		options.prompt,
	]

	return new Promise((resolve) => {
		let stdout = ''
		let stderr = ''

		const proc = spawn('gemini', args, {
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
			saveLog(sessionId, 'gemini', `STDOUT:\n${stdout}\n\nSTDERR:\n${stderr}`)

			if (code !== 0) {
				resolve({
					agent: 'gemini',
					success: false,
					output: '',
					error: stderr || `Gemini exited with code ${code}`,
					durationMs,
				})
				return
			}

			try {
				// Try to parse as JSON
				const result = JSON.parse(stdout.trim()) as GeminiJsonOutput

				if (result.error) {
					resolve({
						agent: 'gemini',
						success: false,
						output: '',
						error: result.error,
						durationMs,
					})
					return
				}

				resolve({
					agent: 'gemini',
					success: true,
					output: result.response || stdout,
					durationMs,
				})
			} catch {
				// If JSON parsing fails, treat stdout as plain text response
				resolve({
					agent: 'gemini',
					success: true,
					output: stdout.trim(),
					durationMs,
				})
			}
		})

		proc.on('error', (err) => {
			if (timeoutId) {
				clearTimeout(timeoutId)
			}

			resolve({
				agent: 'gemini',
				success: false,
				output: '',
				error: `Failed to spawn Gemini: ${err.message}`,
				durationMs: Date.now() - startTime,
			})
		})
	})
}
