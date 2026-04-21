import {describe, expect, test, vi} from 'vitest';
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

const readLoggedOutput = (calls: readonly unknown[][]): string =>
	calls.map(([firstArg]) => (typeof firstArg === 'string' ? firstArg : String(firstArg))).join('\n');

describe('generate', () => {
	test('uses expected default ollama endpoint', () => {
		expect(DEFAULT_OLLAMA_URL).toBe('http://localhost:11434/v1');
	});

	test('strips markdown fences from model output', async () => {
		const result = await generate(problem, {
			model: 'test-model',
			createCompletion: async () => {
				const response = await Promise.resolve({
					choices: [{message: {content: '```ts\nreturn a + b;\n```'}}],
				});
				return response;
			},
		});

		expect(result).toEqual({kind: 'changed-files-v1', files: [{path: 'solution.ts', content: 'return a + b;'}]});
	});

	test('logs request and response when debug is enabled', async () => {
		const logSpy = vi.spyOn(console, 'log');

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

		const output = readLoggedOutput(logSpy.mock.calls);
		expect(output).toContain('[debug] LLM request');
		expect(output).toContain('[debug] LLM response');
		logSpy.mockRestore();
	});

	test('rejects invalid timeout values', async () => {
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

	test('passes timeout to completion call', async () => {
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

	test('prefers problem llm_timeout over global llm timeout', async () => {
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

	test('builds direct refactor prompt with input code', async () => {
		let capturedPrompt = '';
		const createCompletion: GenerateOptions['createCompletion'] = async (request) => {
			const [firstMessage] = request.messages;
			if (!firstMessage) {
				throw new Error('request should include one message');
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

	test('accepts single-string descriptions', async () => {
		let capturedPrompt = '';
		const createCompletion: GenerateOptions['createCompletion'] = async (request) => {
			const [firstMessage] = request.messages;
			if (!firstMessage) {
				throw new Error('request should include one message');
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

	test('reports running phase after model response', async () => {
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

		expect(phases).toEqual(['running']);
	});

	test('reports transfer progress for non-stream responses', async () => {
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
});
