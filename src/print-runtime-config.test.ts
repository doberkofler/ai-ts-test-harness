import {describe, expect, it, vi} from 'vitest';
import {printRuntimeConfig} from './print-runtime-config.ts';
import {type Problem} from './types.ts';
import {DEFAULT_COOLDOWN_TEMP_THRESHOLD} from './config.ts';

const makeProblem = (name: string, category = 'logic'): Problem => ({
	name,
	category,
	description: 'test problem',
	files: [],
	tests: [],
});

describe('printRuntimeConfig', () => {
	it('prints runtime summary with category filter and auth mode', () => {
		const chunks: string[] = [];
		const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array): boolean => {
			chunks.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString());
			return true;
		});

		printRuntimeConfig([makeProblem('one')], {
			model: 'model-a',
			thinking: 'off',
			provider: 'openai',
			connection: 'openai',
			authType: 'api-key',
			debug: true,
			llmTimeoutSecs: 60,
			vitestTimeoutSecs: 60,
			cooldownTempThreshold: DEFAULT_COOLDOWN_TEMP_THRESHOLD,
			ollamaUrl: 'http://localhost:11434/v1',
			selectedCategories: ['logic'],
		});

		const output = chunks.join('');
		expect(output).toContain('AI Test Harness');
		expect(output).toMatch(/^Auth:\s+api-key$/mu);
		expect(output).toMatch(/^Thinking:\s+off$/mu);
		expect(output).toMatch(/^Cooldown:\s+55°C$/mu);
		expect(output).toMatch(/^Results file:\s+model-a\.json$/mu);
		expect(output).toMatch(/^Categories:\s+logic$/mu);
		expect(output.length).toBeGreaterThan(0);
		writeSpy.mockRestore();
	});
});
