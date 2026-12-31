import {describe, expect, it, vi} from 'vitest';
import {DEFAULT_OLLAMA_URL} from './config.ts';
import {generate, type GenerateOptions} from './generate.ts';
import {type Problem} from './types.ts';

const problem: Problem = {
	name: 'sum',
	category: 'arithmetic',
	description: 'Add two integers',
	files: [],
	tests: [],
};

const directRefactorProblem: Problem = {
	name: 'renameVariables',
	category: 'refactor',
	description: 'Rename weak local identifiers in provided code while preserving behavior.',
	files: [{path: 'src/rename.ts', content: 'function rename(a: number): number { const tmp = a + 1; return tmp; }'}],
	tests: [],
};

describe('generate', () => {
	it('uses expected default ollama endpoint', () => {
		expect(DEFAULT_OLLAMA_URL).toBe('http://localhost:11434/v1');
	});

	it('strips markdown fences from model output', async () => {
		const result = await generate(problem, {
			model: 'test-model',
			createCompletion: async () => {
				const response = await Promise.resolve({
					choices: [{message: {content: '```ts\nreturn a + b;\n```'}}],
				});
				return response;
			},
		});

		expect(result).toStrictEqual({kind: 'changed-files-v1', files: [{path: 'solution.ts', content: 'return a + b;'}]});
	});

	it('logs request and response when debug is enabled', async () => {
		const chunks: string[] = [];
		const logSpy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array): boolean => {
			chunks.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString());
			return true;
		});

		await generate(problem, {
			model: 'test-model',
			debug: true,
			createCompletion: async () => {
				const response = await Promise.resolve({
					choices: [{message: {content: 'return a + b;'}}],
				});
				return response;
			},
		});

		const output = chunks.join('');
		expect(output).toContain('[debug] LLM request');
		expect(output).toContain('[debug] LLM response');
		logSpy.mockRestore();
	});

	it('rejects invalid timeout values', async () => {
		await expect(
			generate(problem, {
				model: 'test-model',
				llmTimeoutSecs: 0,
				createCompletion: async () => {
					const response = await Promise.resolve({
						choices: [{message: {content: 'return a + b;'}}],
					});
					return response;
				},
			}),
		).rejects.toThrow('Invalid llm timeout: 0');
	});

	it('passes timeout to completion call', async () => {
		const createCompletion = vi.fn<() => Promise<{choices: {message: {content: string}}[]}>>(async () => {
			const response = await Promise.resolve({
				choices: [{message: {content: 'return a + b;'}}],
			});
			return response;
		});

		await generate(problem, {
			model: 'test-model',
			llmTimeoutSecs: 1234,
			createCompletion,
		});

		expect(createCompletion).toHaveBeenCalledWith(
			expect.objectContaining({model: 'test-model'}),
			expect.objectContaining({timeout: 1_234_000, signal: expect.any(AbortSignal)}),
		);
	});
});

describe('generate prompt construction', () => {
	it('prefers problem llm_timeout over global llm timeout', async () => {
		const createCompletion = vi.fn<() => Promise<{choices: {message: {content: string}}[]}>>(async () => {
			const response = await Promise.resolve({
				choices: [{message: {content: 'return a + b;'}}],
			});
			return response;
		});

		await generate(
			{
				...problem,
				llm_timeout: 3,
			},
			{
				model: 'test-model',
				llmTimeoutSecs: 1234,
				createCompletion,
			},
		);

		expect(createCompletion).toHaveBeenCalledWith(
			expect.objectContaining({model: 'test-model'}),
			expect.objectContaining({timeout: 3000, signal: expect.any(AbortSignal)}),
		);
	});

	it('builds direct refactor prompt with input code', async () => {
		let capturedPrompt = '';
		const createCompletion: GenerateOptions['createCompletion'] = async (request) => {
			const [firstMessage] = request.messages;
			if (typeof firstMessage === 'undefined') {
				throw new TypeError('request should include one message');
			}

			capturedPrompt = firstMessage.content;
			const response = await Promise.resolve({
				choices: [{message: {content: 'function rename(value: number): number { const incrementedValue = value + 1; return incrementedValue; }'}}],
			});
			return response;
		};

		await generate(directRefactorProblem, {
			model: 'test-model',
			createCompletion,
		});

		expect(capturedPrompt).toContain('Initial file content:');
	});

	it('accepts single-string descriptions', async () => {
		let capturedPrompt = '';
		const createCompletion: GenerateOptions['createCompletion'] = async (request) => {
			const [firstMessage] = request.messages;
			if (typeof firstMessage === 'undefined') {
				throw new TypeError('request should include one message');
			}

			capturedPrompt = firstMessage.content;
			const response = await Promise.resolve({
				choices: [{message: {content: 'function sum(a: number, b: number): number { return a + b; }'}}],
			});
			return response;
		};

		await generate(
			{
				...problem,
				description: 'Add two integers',
			},
			{
				model: 'test-model',
				createCompletion,
			},
		);

		expect(capturedPrompt).toContain('Description:');
		expect(capturedPrompt).toContain('Description: Add two integers');
	});
});

describe('generate progress and retries', () => {
	it('reports running phase after model response', async () => {
		const phases: string[] = [];

		await generate(problem, {
			model: 'test-model',
			onPhaseChange: (phase) => {
				phases.push(phase);
			},
			createCompletion: async () => {
				const response = await Promise.resolve({
					choices: [{message: {content: 'return a + b;'}}],
				});
				return response;
			},
		});

		expect(phases).toStrictEqual(['running']);
	});

	it('reports transfer progress for non-stream responses', async () => {
		const transferUpdates: {promptChars: number; responseChars: number}[] = [];

		await generate(problem, {
			model: 'test-model',
			onTransferProgress: (stats) => {
				transferUpdates.push(stats);
			},
			createCompletion: async () => {
				const response = await Promise.resolve({
					choices: [{message: {content: 'de'}}],
				});
				return response;
			},
		});

		expect(transferUpdates).toHaveLength(2);
		const [firstTransferUpdate] = transferUpdates;
		const finalTransferUpdate = transferUpdates.at(-1);
		if (typeof firstTransferUpdate === 'undefined' || typeof finalTransferUpdate === 'undefined') {
			throw new TypeError('expected transfer updates to be present');
		}
		expect(firstTransferUpdate.promptChars).toBeGreaterThan(0);
		expect(firstTransferUpdate.responseChars).toBe(0);
		expect(finalTransferUpdate).toMatchObject({promptChars: firstTransferUpdate.promptChars, responseChars: 2});
	});

	it('retries once when first response has empty content', async () => {
		let attempt = 0;
		let retryPromptContent = '';
		const createCompletion: GenerateOptions['createCompletion'] = async (request) => {
			const response =
				attempt++ === 0
					? {
							choices: [{finish_reason: 'length', message: {reasoning: 'internal thinking'}}],
						}
					: {
							choices: [{finish_reason: 'stop', message: {content: 'return a + b;'}}],
						};

			if (attempt === 2) {
				const [firstMessage] = request.messages;
				if (typeof firstMessage === 'undefined') {
					throw new TypeError('retry request should include one message');
				}
				retryPromptContent = firstMessage.content;
			}

			const resolved = await Promise.resolve(response);
			return resolved;
		};

		const result = await generate(problem, {
			model: 'test-model',
			createCompletion,
		});

		expect(retryPromptContent).toContain('CRITICAL OUTPUT REQUIREMENT:');
		expect(result).toStrictEqual({kind: 'changed-files-v1', files: [{path: 'solution.ts', content: 'return a + b;'}]});
	});
});

describe('generate request options', () => {
	it('throws when retry response still has empty content', async () => {
		let attempt = 0;
		const createCompletion: GenerateOptions['createCompletion'] = async () => {
			attempt += 1;
			const response = await Promise.resolve({
				choices: [{finish_reason: 'length', message: {reasoning: 'still thinking'}}],
			});
			return response;
		};

		await expect(
			generate(problem, {
				model: 'test-model',
				createCompletion,
			}),
		).rejects.toThrow('Empty response for problem: sum');
		expect(attempt).toBe(2);
	});

	it('does not send completion token cap by default', async () => {
		let capturedRequest: {max_completion_tokens?: number} | undefined;
		const createCompletion: GenerateOptions['createCompletion'] = async (request) => {
			capturedRequest = request;
			const response = await Promise.resolve({
				choices: [{message: {content: 'return a + b;'}}],
			});
			return response;
		};

		await generate(problem, {
			model: 'test-model',
			createCompletion,
		});

		expect(capturedRequest).toBeDefined();
		if (typeof capturedRequest === 'undefined') {
			throw new TypeError('expected request to be captured');
		}
		expect('max_completion_tokens' in capturedRequest).toBe(false);
	});

	it('uses minimal reasoning effort when thinking is off for OpenAI providers', async () => {
		let capturedRequest: {reasoning_effort?: string} | undefined;
		const createCompletion: GenerateOptions['createCompletion'] = async (request) => {
			capturedRequest = request;
			const response = await Promise.resolve({
				choices: [{message: {content: 'return a + b;'}}],
			});
			return response;
		};

		await generate(problem, {
			provider: 'openai',
			thinking: 'off',
			model: 'test-model',
			createCompletion,
		});

		expect(capturedRequest).toBeDefined();
		if (typeof capturedRequest === 'undefined') {
			throw new TypeError('expected request to be captured');
		}
		expect(capturedRequest.reasoning_effort).toBe('minimal');
	});
});

describe('generate thinking options', () => {
	it('does not send reasoning effort when thinking is on', async () => {
		let capturedRequest: {reasoning_effort?: string} | undefined;
		const createCompletion: GenerateOptions['createCompletion'] = async (request) => {
			capturedRequest = request;
			const response = await Promise.resolve({
				choices: [{message: {content: 'return a + b;'}}],
			});
			return response;
		};

		await generate(problem, {
			provider: 'openai',
			thinking: 'on',
			model: 'test-model',
			createCompletion,
		});

		expect(capturedRequest).toBeDefined();
		if (typeof capturedRequest === 'undefined') {
			throw new TypeError('expected request to be captured');
		}
		expect('reasoning_effort' in capturedRequest).toBe(false);
	});
});
