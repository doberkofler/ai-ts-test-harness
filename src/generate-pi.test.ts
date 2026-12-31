import {describe, expect, it, vi} from 'vitest';
import {generate} from './generate.ts';
import {type Problem} from './types.ts';

const problem: Problem = {
	name: 'sum',
	category: 'arithmetic',
	description: 'Add two integers',
	files: [],
	tests: [],
};

describe('generate with provider settings', () => {
	it('uses completion API even when provider is set', async () => {
		const createCompletion = vi.fn<() => Promise<{choices: {message: {content: string}}[]}>>(async () => {
			const response = await Promise.resolve({
				choices: [{message: {content: 'return a + b;'}}],
			});
			return response;
		});

		const result = await generate(problem, {
			provider: 'openai-codex',
			model: 'gpt-5.3-codex',
			createCompletion,
		});

		expect(result).toStrictEqual({kind: 'changed-files-v1', files: [{path: 'solution.ts', content: 'return a + b;'}]});
		expect(createCompletion).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({model: 'gpt-5.3-codex'}),
			expect.objectContaining({timeout: expect.any(Number), signal: expect.any(AbortSignal)}),
		);
	});
});
