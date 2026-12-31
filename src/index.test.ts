import {describe, expect, it} from 'vitest';
import {buildExecuteRunOptions, buildRuntimeConfig, formatResultsFile, parseCategoryFilter, selectProblems, selectProblemsByFilters} from './run.ts';
import {formatResultsHtmlFile, parseResultsFile} from './report.ts';
import {toCliErrorMessage} from './index.ts';
import {type Problem, type Result} from './types.ts';
import {DEFAULT_COOLDOWN_TEMP_THRESHOLD} from './config.ts';

const llmMetrics = (llmDurationMs: number): Result['llm_metrics'] => ({
	llm_duration_ms: llmDurationMs,
	tokens_sent: 0,
	tokens_received: 0,
	average_tokens_per_second: 0,
});

const problems: Problem[] = [
	{
		name: 'fizzbuzz',
		category: 'logic',
		description: 'Return fizzbuzz values',
		files: [],
		tests: [],
	},
	{
		name: 'renameVariables',
		category: 'refactor',
		description: 'Rename short variables',
		files: [],
		tests: [],
	},
];

describe('formatResultsFile', () => {
	it('returns lean payload fields', () => {
		const results: Result[] = [
			{problem: 'sum', category: 'arithmetic', program: 'return a + b;', passed: true, llm_metrics: llmMetrics(10)},
			{problem: 'max', category: 'arithmetic', program: 'return Math.max(a, b);', passed: false, error: 'boom', llm_metrics: llmMetrics(12)},
		];

		const output = formatResultsFile(results, {
			model: 'test-model',
			ollamaUrl: 'http://localhost:11434/v1',
			llmTimeoutSecs: 5,
			vitestTimeoutSecs: 60,
			cooldownTempThreshold: 50,
			debug: false,
		});

		expect(output.results).toStrictEqual([
			{problem: 'sum', category: 'arithmetic', program: 'return a + b;', passed: true, llm_metrics: llmMetrics(10)},
			{problem: 'max', category: 'arithmetic', program: 'return Math.max(a, b);', passed: false, error: 'boom', llm_metrics: llmMetrics(12)},
		]);
	});

	it('does not persist auth credentials into result payload', () => {
		const output = formatResultsFile([], {
			model: 'test-model',
			provider: 'openrouter',
			connection: 'openrouter',
			authType: 'api-key',
			ollamaUrl: 'http://localhost:11434/v1',
			llmTimeoutSecs: 5,
			vitestTimeoutSecs: 60,
			debug: false,
		});

		expect(output).not.toHaveProperty('api_key');
		expect(output).not.toHaveProperty('oauth_token');
	});
});

describe('run context builders', () => {
	it('buildRuntimeConfig keeps selected categories and auth settings', () => {
		const config = buildRuntimeConfig(
			{
				model: 'test-model',
				thinking: 'off',
				debug: true,
				compress: false,
				overwriteResults: false,
				llmTimeoutSecs: 90,
				vitestTimeoutSecs: 60,
				cooldownTemp: 0,
				test: 'fizzbuzz',
				category: 'logic',
			},
			['logic'],
			{
				connectionId: 'c1',
				provider: 'openai',
				requestedModel: 'test-model',
				resolvedModel: 'openai/test-model',
				modelId: 'test-model',
				connectionName: 'openai',
				baseUrl: 'http://localhost:11434/v1',
				authType: 'api-key',
				apiKey: 'sk-123',
			},
		);

		expect(config).toStrictEqual({
			model: 'test-model',
			thinking: 'off',
			provider: 'openai',
			connection: 'openai',
			authType: 'api-key',
			debug: true,
			compress: false,
			overwriteResults: false,
			llmTimeoutSecs: 90,
			vitestTimeoutSecs: 60,
			cooldownTempThreshold: 0,
			ollamaUrl: 'http://localhost:11434/v1',
			selectedCategories: ['logic'],
		});
	});

	it('buildExecuteRunOptions contains only execution options', () => {
		const executeOptions = buildExecuteRunOptions(
			{
				model: 'test-model',
				thinking: 'off',
				debug: false,
				compress: false,
				overwriteResults: false,
				llmTimeoutSecs: 90,
				vitestTimeoutSecs: 60,
				cooldownTemp: DEFAULT_COOLDOWN_TEMP_THRESHOLD,

				test: undefined,
				category: undefined,
			},
			{
				connectionId: 'openrouter:openrouter',
				provider: 'openrouter',
				requestedModel: 'openrouter/anthropic/claude-3.7-sonnet',
				resolvedModel: 'openrouter/anthropic/claude-3.7-sonnet',
				modelId: 'anthropic/claude-3.7-sonnet',
				connectionName: 'openrouter',
				baseUrl: 'https://openrouter.ai/api/v1',
				authType: 'oauth-token',
				oauthToken: 'oauth-token',
			},
		);

		expect(executeOptions).toStrictEqual({
			model: 'anthropic/claude-3.7-sonnet',
			provider: 'openrouter',
			thinking: 'off',
			debug: false,
			llmTimeoutSecs: 90,
			vitestTimeoutSecs: 60,
			cooldownTempThreshold: DEFAULT_COOLDOWN_TEMP_THRESHOLD,
			ollamaUrl: 'https://openrouter.ai/api/v1',
			oauthToken: 'oauth-token',
		});
	});
});

describe('formatResultsHtmlFile', () => {
	it('renders an interactive HTML report with summary and rows', () => {
		const results: Result[] = [
			{problem: 'sum', category: 'arithmetic', program: 'return a + b;', passed: true, llm_metrics: llmMetrics(10)},
			{problem: 'max', category: 'arithmetic', program: 'return Math.max(a, b);', passed: false, error: 'boom', llm_metrics: llmMetrics(12)},
		];

		const html = formatResultsHtmlFile(results, {
			model: 'test-model',
			ollamaUrl: 'http://localhost:11434/v1',
			llmTimeoutSecs: 5,
			vitestTimeoutSecs: 60,
			debug: false,
		});

		expect(html).toContain('<title>AI Test Harness Results</title>');
		expect(html).toContain('const data = ');
		expect(html).toContain('Search by problem or category...');
		expect(html).toContain('Pass Rate');
		expect(html).toContain('Total LLM Duration');
		expect(html).toContain('Avg Tokens/Sec');
		expect(html).toContain('test-model');
		expect(html).toContain('Category');
		expect(html).toContain('Details');
		expect(html).toContain('data-detail-key');
		expect(html).toContain('data-detail-section');
		expect(html).toContain('Details and metrics');
		expect(html).toContain('Error output');
		expect(html).toContain('Vitest inputs');
		expect(html).toContain('Model output:');
		expect(html).toContain('Workspace under test:');
		expect(html).toContain('Tests used by Vitest:');
		expect(html).toContain('Reference solution');
		expect(html).not.toContain('Diff vs reference');
		expect(html).toContain('drilldown-row');
		expect(html).toContain('metrics-grid');
		expect(html).toContain('arithmetic');
		expect(html).toContain('sum');
		expect(html).toContain('max');
		expect(html).toContain('return a + b;');
	});
});

describe('parseResultsFile', () => {
	it('parses a valid results payload', () => {
		const payload = formatResultsFile([{problem: 'sum', category: 'arithmetic', program: 'return a + b;', passed: true, llm_metrics: llmMetrics(10)}], {
			model: 'test-model',
			ollamaUrl: 'http://localhost:11434/v1',
			llmTimeoutSecs: 5,
			vitestTimeoutSecs: 60,
			debug: false,
		});

		expect(parseResultsFile(JSON.stringify(payload))).toStrictEqual(payload);
	});

	it('throws for invalid results payload shape', () => {
		expect(() => parseResultsFile(JSON.stringify({generated_at: '2025-01-01T00:00:00.000Z'}))).toThrow(/Invalid input|model/u);
	});
});

describe('parseCategoryFilter', () => {
	it('parses comma separated values', () => {
		expect(parseCategoryFilter('logic, refactor')).toStrictEqual(['logic', 'refactor']);
	});

	it('deduplicates and normalizes values', () => {
		expect(parseCategoryFilter('Logic,logic')).toStrictEqual(['logic']);
	});

	it('throws for blank values', () => {
		expect(() => parseCategoryFilter('  ')).toThrow('Invalid --category value');
	});

	it('throws for empty items', () => {
		expect(() => parseCategoryFilter('logic,')).toThrow('Invalid --category value');
	});
});

describe('selectProblems', () => {
	it('returns all problems when --test is not provided', () => {
		expect(selectProblems(problems)).toStrictEqual(problems);
	});

	it('returns a single problem for an exact test name', () => {
		expect(selectProblems(problems, 'fizzbuzz')).toStrictEqual([problems[0]]);
	});

	it('throws for unknown test names', () => {
		expect(() => selectProblems(problems, 'does-not-exist')).toThrow('Unknown --test value: does-not-exist');
	});

	it('throws for blank test value', () => {
		expect(() => selectProblems(problems, '   ')).toThrow('Invalid --test value:    ');
	});
});

describe('selectProblemsByFilters', () => {
	it('filters by category', () => {
		expect(selectProblemsByFilters(problems, undefined, ['refactor'])).toStrictEqual([problems[1]]);
	});

	it('throws if no category matches', () => {
		expect(() => selectProblemsByFilters(problems, undefined, ['unknown'])).toThrow('No problems matched --category values: unknown');
	});
});

describe('toCliErrorMessage', () => {
	it('returns error message for Error instances', () => {
		expect(toCliErrorMessage(new TypeError('No configured connections found.'))).toBe('No configured connections found.');
	});

	it('returns fallback text for unknown values', () => {
		expect(toCliErrorMessage(null)).toBe('null');
	});
});
