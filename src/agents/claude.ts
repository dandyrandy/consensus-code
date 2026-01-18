import { spawn } from 'child_process'
import type { AgentInvokeOptions, AgentResult } from '../types.js'
import { saveLog } from '../state.js'

interface ClaudeJsonOutput {
	type: 'result'
	subtype: 'success' | 'error'
	result?: string
	session_id?: string
	cost_usd?: number
	duration_ms?: number
	error?: string
}

export async function invokeClaude(
	sessionId: string,
	options: AgentInvokeOptions
): Promise<AgentResult> {
	const startTime = Date.now()

	const args = [
		'-p', options.prompt,
		'--output-format', 'json',
		'--model', 'claude-opus-4-5',
	]

	// Add session continuation if available
	if (options.sessionId) {
		args.push('--resume', options.sessionId)
	}

	return new Promise((resolve) => {
		let stdout = ''
		let stderr = ''

		const proc = spawn('claude', args, {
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
			saveLog(sessionId, 'claude', `STDOUT:\n${stdout}\n\nSTDERR:\n${stderr}`)

			if (code !== 0) {
				resolve({
					agent: 'claude',
					success: false,
					output: '',
					error: stderr || `Claude exited with code ${code}`,
					durationMs,
				})
				return
			}

			try {
				// Parse JSON output - Claude outputs JSONL, get the last result line
				const lines = stdout.trim().split('\n')
				let result: ClaudeJsonOutput | undefined

				for (const line of lines) {
					try {
						const parsed = JSON.parse(line)
						if (parsed.type === 'result') {
							result = parsed
						}
					} catch {
						// Skip non-JSON lines
					}
				}

				if (!result) {
					resolve({
						agent: 'claude',
						success: false,
						output: stdout,
						error: 'Could not parse Claude output',
						durationMs,
					})
					return
				}

				if (result.subtype === 'error') {
					resolve({
						agent: 'claude',
						success: false,
						output: '',
						error: result.error || 'Unknown Claude error',
						durationMs,
					})
					return
				}

				resolve({
					agent: 'claude',
					success: true,
					output: result.result || '',
					sessionId: result.session_id,
					durationMs,
				})
			} catch (err) {
				resolve({
					agent: 'claude',
					success: false,
					output: stdout,
					error: `Failed to parse Claude output: ${err}`,
					durationMs,
				})
			}
		})

		proc.on('error', (err) => {
			if (timeoutId) {
				clearTimeout(timeoutId)
			}

			resolve({
				agent: 'claude',
				success: false,
				output: '',
				error: `Failed to spawn Claude: ${err.message}`,
				durationMs: Date.now() - startTime,
			})
		})
	})
}
