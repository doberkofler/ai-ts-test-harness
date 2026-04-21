import OpenAI from 'openai';
import {z} from 'zod';
import {DEFAULT_LLM_TIMEOUT_SECS, DEFAULT_OLLAMA_URL} from './config.ts';
import {type RunPhase} from './run-phase.ts';
import {type RunTransferStats} from './run-transfer.ts';
import {type ChangedFilesArtifact, type Problem, type WorkspaceFile} from './types.ts';

const clientsByUrl = new Map<string, OpenAI>();
const DEBUG_SECTION_RULE = '='.repeat(72);
const DEBUG_CONTENT_RULE = '-'.repeat(72);

const changedFilesArtifactSchema = z.object({
	kind: z.literal('changed-files-v1'),
	files: z.array(
		z.object({
			path: z.string().min(1),
			content: z.string(),
		}),
	),
});

type ChatCompletionResponse = {
	choices: {
		message?: {
			content?: string | null;
		};
	}[];
};

type CompletionRequest = {
	model: string;
	temperature: number;
	max_completion_tokens: number;
	messages: {role: 'user'; content: string}[];
};

type CompletionOptions = {
	timeout: number;
	signal?: AbortSignal;
};

type CreateCompletion = (request: CompletionRequest, options: CompletionOptions) => Promise<ChatCompletionResponse>;

export type GenerateOptions = {
	model: string;
	provider?: string;
	ollamaUrl?: string;
	apiKey?: string;
	oauthToken?: string;
	debug?: boolean;
	llmTimeoutSecs?: number;
	onPhaseChange?: (phase: RunPhase) => void;
	onTransferProgress?: (stats: RunTransferStats) => void;
	createCompletion?: CreateCompletion;
};

const createCompletionForUrl = (ollamaUrl: string, authKey?: string): CreateCompletion => {
	const clientKey = `${ollamaUrl}|${authKey ?? 'ollama'}`;
	const client = clientsByUrl.get(clientKey) ?? new OpenAI({baseURL: ollamaUrl, apiKey: authKey ?? 'ollama', maxRetries: 0});
	if (!clientsByUrl.has(clientKey)) {
		clientsByUrl.set(clientKey, client);
	}

	return async (request, options) => {
		const response = await client.chat.completions.create(request, {timeout: options.timeout, signal: options.signal});
		return response;
	};
};

/*
 * Strip markdown fences models often emit
 */
const stripFences = (text: string): string =>
	text
		.replace(/^```(?:json|typescript|ts)?\n?/m, '')
		.replace(/\n?```$/m, '')
		.trim();

const renderWorkspace = (files: readonly WorkspaceFile[]): string =>
	files.map((file) => [`--- FILE: ${file.path} ---`, file.content, `--- END FILE ---`].join('\n')).join('\n\n');

const parseArtifact = (responseText: string, fallbackPath: string): ChangedFilesArtifact => {
	const cleaned = stripFences(responseText);
	try {
		const parsedJson: unknown = JSON.parse(cleaned);
		return changedFilesArtifactSchema.parse(parsedJson);
	} catch {
		return {
			kind: 'changed-files-v1',
			files: [{path: fallbackPath, content: cleaned}],
		};
	}
};

const resolveLlmTimeoutSecs = (llmTimeoutSecs: number): number => {
	if (!Number.isFinite(llmTimeoutSecs) || llmTimeoutSecs <= 0) {
		throw new TypeError(`Invalid llm timeout: ${llmTimeoutSecs}`);
	}

	return llmTimeoutSecs;
};

const TIMEOUT_ERROR_MESSAGE = 'Request timed out.';
const DEFAULT_MAX_COMPLETION_TOKENS = 8192;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const readErrorStringField = (error: unknown, field: 'name' | 'code' | 'type' | 'message'): string | undefined => {
	if (!isRecord(error)) {
		return undefined;
	}

	const raw = error[field];
	return typeof raw === 'string' ? raw : undefined;
};

const isTimeoutLikeError = (error: unknown): boolean => {
	const message = readErrorStringField(error, 'message') ?? (error instanceof Error ? error.message : String(error));
	const name = readErrorStringField(error, 'name') ?? (error instanceof Error ? error.name : undefined);
	const code = readErrorStringField(error, 'code');
	const type = readErrorStringField(error, 'type');

	if (typeof code === 'string' && /timed?out|abort/i.test(code)) {
		return true;
	}

	if (typeof type === 'string' && /timed?out|abort/i.test(type)) {
		return true;
	}

	if (typeof name === 'string' && /timeout|abort/i.test(name)) {
		return true;
	}

	return /timed?\s*out|abort/i.test(message);
};

const normalizeTimeoutError = (error: unknown): never => {
	if (isTimeoutLikeError(error)) {
		throw new Error(TIMEOUT_ERROR_MESSAGE, {cause: error});
	}

	throw error;
};

const printDebugBlock = (header: string, body: string, metadata?: readonly string[]): void => {
	console.log(`\n${DEBUG_SECTION_RULE}`);
	console.log(`[debug] ${header}`);
	if (metadata) {
		for (const line of metadata) {
			console.log(`[debug] ${line}`);
		}
	}
	console.log(DEBUG_CONTENT_RULE);
	console.log(body);
	console.log(DEBUG_SECTION_RULE);
};

/*
 * Ask the model for a solution payload.
 * For implementation problems this is function code;
 * for direct-refactor problems this is transformed source code.
 */
export const generate = async (problem: Problem, options: GenerateOptions): Promise<ChangedFilesArtifact> => {
	const llmTimeoutSecs = resolveLlmTimeoutSecs(
		typeof problem.llm_timeout === 'number' && Number.isFinite(problem.llm_timeout)
			? problem.llm_timeout
			: (options.llmTimeoutSecs ?? DEFAULT_LLM_TIMEOUT_SECS),
	);
	const workspaceFiles = Array.isArray(problem.files) ? problem.files : [];
	const description = Array.isArray(problem.description) ? problem.description.join(' ') : problem.description;
	const setPhase = (phase: RunPhase): void => {
		if (typeof options.onPhaseChange === 'function') {
			options.onPhaseChange(phase);
		}
	};
	const setTransferProgress = (stats: RunTransferStats): void => {
		if (typeof options.onTransferProgress === 'function') {
			options.onTransferProgress(stats);
		}
	};

	const targetFiles = workspaceFiles.filter((f) => f.path !== 'original.ts');
	const isSingleFile = targetFiles.length === 1;
	const [firstTargetFile] = targetFiles;
	const fallbackPath = firstTargetFile ? firstTargetFile.path : 'solution.ts';

	const prompt =
		isSingleFile && firstTargetFile
			? [
					`You are working in a TypeScript workspace benchmark.`,
					`Apply the requested changes to the following file: ${fallbackPath}`,
					`Return ONLY the valid TypeScript code for this file.`,
					`Do not include markdown fences or any explanation.`,
					``,
					`Problem: ${problem.category}/${problem.name}`,
					`Description: ${description}`,
					``,
					`Initial file content:`,
					firstTargetFile.content,
				].join('\n')
			: [
					`You are working in a TypeScript workspace benchmark.`,
					`Apply the requested changes to the provided files.`,
					`Return ONLY valid JSON matching this exact schema:`,
					`{`,
					`  "kind": "changed-files-v1",`,
					`  "files": [{"path": "relative/path.ts", "content": "full file content"}]`,
					`}`,
					`Do not include markdown fences, prose, or extra keys.`,
					``,
					`Problem: ${problem.category}/${problem.name}`,
					`Description: ${description}`,
					`LLM timeout (s): ${llmTimeoutSecs}`,
					``,
					`Initial files:`,
					renderWorkspace(targetFiles),
				].join('\n');

	if (options.debug === true) {
		printDebugBlock('LLM request', prompt, [`problem: ${problem.name}`, `model: ${options.model}`]);
	}

	const authKey = options.apiKey ?? options.oauthToken;
	const requestTimeoutMs = llmTimeoutSecs * 1000;
	const ollamaUrl = options.ollamaUrl ?? DEFAULT_OLLAMA_URL;
	const completion = options.createCompletion ?? createCompletionForUrl(ollamaUrl, authKey);
	const request: CompletionRequest = {
		model: options.model,
		temperature: 0,
		max_completion_tokens: DEFAULT_MAX_COMPLETION_TOKENS,
		messages: [
			{
				role: 'user',
				content: prompt,
			},
		],
	};

	const promptChars = prompt.length;
	setTransferProgress({promptChars, responseChars: 0});

	const res = await completion(request, {timeout: requestTimeoutMs, signal: AbortSignal.timeout(requestTimeoutMs)}).catch((error: unknown) =>
		normalizeTimeoutError(error),
	);

	const [firstChoice] = res.choices;
	const message = firstChoice && 'message' in firstChoice ? firstChoice.message : undefined;
	const text = message && 'content' in message ? message.content : undefined;
	if (typeof text !== 'string') {
		throw new TypeError(`Empty response for problem: ${problem.name}`);
	}

	setTransferProgress({promptChars, responseChars: text.length});
	setPhase('running');

	if (options.debug === true) {
		printDebugBlock('LLM response', text, [`problem: ${problem.name}`]);
	}

	return parseArtifact(text, fallbackPath);
};
