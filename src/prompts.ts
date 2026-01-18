import type { Artifact } from './types.js'

// ============================================
// PHASE 1: PLANNING
// ============================================

export function createInitialPlanPrompt(taskDescription: string): string {
	return `You are starting a new development task. Create a detailed implementation plan.

## Task Description
${taskDescription}

## Instructions
1. Analyze the task requirements carefully
2. Break down the implementation into clear, sequential steps
3. Identify files that will need to be created or modified
4. Note any potential challenges or edge cases
5. Consider testing requirements

## Output Format
Provide a structured implementation plan with:
- **Overview**: Brief summary of the approach
- **Steps**: Numbered list of implementation steps
- **Files**: List of files to create/modify
- **Considerations**: Edge cases, potential issues, dependencies
- **Testing**: How to verify the implementation works

Be thorough but concise. This plan will be reviewed by other AI agents before implementation.`
}

export function createCritiquePrompt(
	taskDescription: string,
	initialPlan: string,
	agent: 'gemini' | 'codex'
): string {
	const agentContext = agent === 'gemini'
		? 'You are a senior software architect reviewing an implementation plan.'
		: 'You are a senior software engineer reviewing an implementation plan.'

	return `${agentContext}

## Original Task
${taskDescription}

## Proposed Implementation Plan
${initialPlan}

## Your Role
Critically review this plan and identify:
1. **Gaps**: Missing steps or considerations
2. **Risks**: Potential issues with the approach
3. **Improvements**: Better alternatives or optimizations
4. **Questions**: Clarifications needed before implementation

## Output Format
Provide structured feedback with:
- **Strengths**: What's good about the plan
- **Concerns**: Issues that need addressing
- **Suggestions**: Specific improvements to make
- **Priority Items**: Most critical changes needed

Be constructive and specific. Your feedback will help improve the final implementation plan.`
}

export function createConsolidatePlanPrompt(
	taskDescription: string,
	initialPlan: string,
	critiques: Artifact[]
): string {
	const critiqueText = critiques
		.map(c => `### Critique from ${c.agent}\n\n${c.content}`)
		.join('\n\n---\n\n')

	return `You created an initial implementation plan that was reviewed by other AI agents. Now consolidate their feedback into a final plan.

## Original Task
${taskDescription}

## Your Initial Plan
${initialPlan}

## Critiques Received
${critiqueText}

## Instructions
1. Review all feedback carefully
2. Incorporate valid suggestions
3. Address raised concerns
4. Maintain what works well
5. Resolve any conflicting suggestions with reasoned decisions

## Output Format
Provide the **final consolidated plan** with:
- **Overview**: Updated summary
- **Implementation Steps**: Refined numbered steps
- **Files to Modify**: Complete list with descriptions
- **Risk Mitigation**: How you'll handle identified risks
- **Testing Strategy**: Updated verification approach

This is the plan that will be implemented after user approval.`
}

// ============================================
// PHASE 2: FIRST IMPLEMENTATION
// ============================================

export function createImplementPrompt(
	taskDescription: string,
	consolidatedPlan: string,
	userFeedback?: string
): string {
	const feedbackSection = userFeedback
		? `\n## User Feedback from Checkpoint\n${userFeedback}\n`
		: ''

	return `Implement the approved plan. Make the code changes now.

## Task
${taskDescription}

## Approved Plan
${consolidatedPlan}
${feedbackSection}
## Instructions
1. Follow the plan step by step
2. Make all necessary code changes
3. Create any new files as specified
4. Ensure code follows project conventions
5. Add appropriate comments where helpful

Implement the changes now. After implementation, summarize what you did.`
}

export function createCodeReviewPrompt(
	taskDescription: string,
	plan: string,
	gitDiff: string,
	agent: 'gemini' | 'codex'
): string {
	const agentContext = agent === 'gemini'
		? 'You are a senior software architect performing a code review.'
		: 'You are a senior software engineer performing a code review.'

	return `${agentContext}

## Task Being Implemented
${taskDescription}

## Implementation Plan
${plan}

## Code Changes (git diff)
\`\`\`diff
${gitDiff}
\`\`\`

## Your Role
Review the code changes and provide feedback on:
1. **Correctness**: Does the code correctly implement the plan?
2. **Quality**: Code style, readability, maintainability
3. **Bugs**: Potential bugs or edge cases not handled
4. **Security**: Any security concerns
5. **Performance**: Performance implications

## Output Format
Provide structured code review with:
- **Summary**: Overall assessment (approve/request changes)
- **Issues**: Specific problems found (with file:line references)
- **Suggestions**: Improvements to consider
- **Positive Notes**: What was done well

Be specific and actionable in your feedback.`
}

export function createRevisionPlanPrompt(
	taskDescription: string,
	plan: string,
	reviews: Artifact[],
	userFeedback?: string
): string {
	const reviewText = reviews
		.map(r => `### Review from ${r.agent}\n\n${r.content}`)
		.join('\n\n---\n\n')

	const feedbackSection = userFeedback
		? `\n## User Feedback\n${userFeedback}\n`
		: ''

	return `Your implementation has been reviewed. Create a revision plan based on the feedback.

## Original Task
${taskDescription}

## Original Plan
${plan}

## Code Reviews Received
${reviewText}
${feedbackSection}
## Instructions
1. Analyze all review feedback
2. Identify issues that need to be fixed
3. Prioritize by severity
4. Create a clear revision plan

## Output Format
Provide a **revision plan** with:
- **Issues to Fix**: List of specific issues to address
- **Fixes**: How each issue will be resolved
- **Files to Change**: Which files need modifications
- **Order of Operations**: Sequence of fixes

This revision plan will be shown to the user before implementation.`
}

// ============================================
// PHASE 3: REFINEMENT
// ============================================

export function createRefinePrompt(
	taskDescription: string,
	revisionPlan: string,
	userFeedback?: string
): string {
	const feedbackSection = userFeedback
		? `\n## User Feedback from Checkpoint\n${userFeedback}\n`
		: ''

	return `Implement the revision plan to address the code review feedback.

## Task
${taskDescription}

## Revision Plan
${revisionPlan}
${feedbackSection}
## Instructions
1. Follow the revision plan
2. Fix all identified issues
3. Ensure fixes don't introduce new problems
4. Maintain code quality

Implement the refinements now. After implementation, summarize what you changed.`
}

export function createFinalReviewPrompt(
	taskDescription: string,
	plan: string,
	gitDiff: string,
	previousReviews: Artifact[],
	agent: 'gemini' | 'codex'
): string {
	const agentContext = agent === 'gemini'
		? 'You are performing a final review before code is merged.'
		: 'You are performing a final review before code is merged.'

	const previousIssues = previousReviews
		.map(r => `### Previous review from ${r.agent}\n\n${r.content}`)
		.join('\n\n---\n\n')

	return `${agentContext}

## Task
${taskDescription}

## Implementation Plan
${plan}

## Previous Review Issues
${previousIssues}

## Current Code Changes (git diff)
\`\`\`diff
${gitDiff}
\`\`\`

## Your Role
This is the FINAL review. Check:
1. Were previous review issues addressed?
2. Are there any remaining concerns?
3. Is the code ready for merge?

## Output Format
- **Status**: APPROVED or NEEDS_CHANGES
- **Previous Issues**: Which were addressed, which remain
- **New Issues**: Any new problems introduced
- **Final Notes**: Anything else before merge

Be thorough - this is the last review before the code is finalized.`
}

export function createFinalPlanPrompt(
	taskDescription: string,
	finalReviews: Artifact[],
	userFeedback?: string
): string {
	const reviewText = finalReviews
		.map(r => `### Final review from ${r.agent}\n\n${r.content}`)
		.join('\n\n---\n\n')

	const feedbackSection = userFeedback
		? `\n## User Feedback\n${userFeedback}\n`
		: ''

	return `Final reviews are in. Prepare the final implementation plan.

## Task
${taskDescription}

## Final Reviews
${reviewText}
${feedbackSection}
## Instructions
1. Address any remaining issues from final reviews
2. If reviews are approved, summarize completion status
3. If changes needed, create a focused fix plan

## Output Format
If APPROVED by reviewers:
- **Status**: Ready for final implementation
- **Remaining Work**: Any cleanup or polish needed
- **Summary**: What the implementation accomplishes

If NEEDS_CHANGES:
- **Issues to Address**: Remaining problems
- **Fix Plan**: How to resolve them
- **Files to Change**: Specific modifications

This plan will be reviewed by the user before final implementation.`
}

// ============================================
// PHASE 4: FINAL IMPLEMENTATION
// ============================================

export function createFinalImplementPrompt(
	taskDescription: string,
	finalPlan: string,
	userFeedback?: string
): string {
	const feedbackSection = userFeedback
		? `\n## User Feedback from Checkpoint\n${userFeedback}\n`
		: ''

	return `Complete the final implementation.

## Task
${taskDescription}

## Final Plan
${finalPlan}
${feedbackSection}
## Instructions
1. Complete any remaining work
2. Ensure everything is properly implemented
3. Clean up any temporary code
4. Verify the implementation is complete

Finalize the implementation now. Provide a completion summary when done.`
}

// ============================================
// UTILITY
// ============================================

export function getGitDiffCommand(): string {
	return 'git diff HEAD'
}

export function getStagedDiffCommand(): string {
	return 'git diff --cached'
}

export function getAllChangesCommand(): string {
	return 'git diff HEAD --unified=5'
}
