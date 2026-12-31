import {describe, expect, it} from 'vitest';
import {parseCategoryFilter} from './core/problem-selection.ts';
import {parseIntOption, parseOptionalNonEmptyOption, parseRequiredOption} from './core/parsing.ts';
import {summarizeResults} from './core/results-summary.ts';
import {parseFunctionNameFromSignature} from './core/signature.ts';
import {parseRunCommandOptions} from './run-options.ts';
import {type Result} from './types.ts';
import {DEFAULT_COOLDOWN_TEMP_THRESHOLD} from './config.ts';

const llmMetrics = (llmDurationMs: number): Result['llm_metrics'] => ({
	llm_duration_ms: llmDurationMs,
	tokens_sent: 0,
	tokens_received: 0,
	average_tokens_per_second: 0,
});

describe('parseIntOption', () => {
	it('parses valid integers', () => {
		expect(parseIntOption('120', {optionName: '--llm-timeout', minimum: 1})).toBe(120);
	});

	it('throws for values below minimum', () => {
		expect(() => parseIntOption('0', {optionName: '--llm-timeout', minimum: 1})).toThrow('Invalid --llm-timeout value: 0');
	});

	it('throws for non-numeric values', () => {
		expect(() => parseIntOption('abc', {optionName: '--llm-timeout', minimum: 1})).toThrow('Invalid --llm-timeout value: abc');
	});
});

describe('parseRequiredOption', () => {
	it('returns non-empty values', () => {
		expect(parseRequiredOption('results.json', '--output')).toBe('results.json');
	});

	it('throws for empty values', () => {
		expect(() => parseRequiredOption('', '--output')).toThrow('Invalid --output value: ');
	});
});

describe('parseOptionalNonEmptyOption', () => {
	it('accepts undefined', () => {
		expect(parseOptionalNonEmptyOption(undefined, '--api-key')).toBeUndefined();
	});

	it('returns non-empty optional value', () => {
		expect(parseOptionalNonEmptyOption('token', '--oauth-token')).toBe('token');
	});

	it('throws for empty optional value', () => {
		expect(() => parseOptionalNonEmptyOption('', '--api-key')).toThrow('Invalid --api-key value');
	});
});

describe('parseFunctionNameFromSignature', () => {
	it('extracts function names from signature strings', () => {
		expect(parseFunctionNameFromSignature('function sum(a: number, b: number): number')).toBe('sum');
	});

	it('throws when signature is invalid', () => {
		expect(() => parseFunctionNameFromSignature('const sum = (a: number, b: number): number => a + b;')).toThrow(
			'Unable to extract function name from signature',
		);
	});
});

describe('summarizeResults', () => {
	it('returns correct totals and pass rate', () => {
		const results: Result[] = [
			{problem: 'sum', category: 'arithmetic', program: 'return a + b;', passed: true, llm_metrics: llmMetrics(10)},
			{problem: 'max', category: 'arithmetic', program: 'return Math.max(a, b);', passed: false, llm_metrics: llmMetrics(11)},
			{problem: 'min', category: 'arithmetic', program: 'return Math.min(a, b);', passed: true, llm_metrics: llmMetrics(12)},
		];

		expect(summarizeResults(results)).toStrictEqual({
			total: 3,
			passed: 2,
			failed: 1,
			passRatePercent: 67,
		});
	});

	it('handles empty result sets', () => {
		expect(summarizeResults([])).toStrictEqual({
			total: 0,
			passed: 0,
			failed: 0,
			passRatePercent: 0,
		});
	});
});

describe('parseRunCommandOptions', () => {
	it('parses and validates run options', () => {
		expect(
			parseRunCommandOptions({
				model: 'test-model',
				thinking: 'on',
				debug: false,
				compress: false,
				overwriteResults: false,
				llmTimeoutSecs: '120',
				vitestTimeoutSecs: '60',
				cooldownTemp: String(DEFAULT_COOLDOWN_TEMP_THRESHOLD),
				test: 'fizzbuzz',
				category: 'logic',
			}),
		).toStrictEqual({
			model: 'test-model',
			thinking: 'on',
			debug: false,
			compress: false,
			overwriteResults: false,
			llmTimeoutSecs: 120,
			vitestTimeoutSecs: 60,
			cooldownTemp: DEFAULT_COOLDOWN_TEMP_THRESHOLD,
			test: 'fizzbuzz',
			category: 'logic',
		});
	});

	it('throws for invalid timeout values', () => {
		expect(() =>
			parseRunCommandOptions({
				model: 'test-model',
				thinking: 'off',
				debug: false,
				compress: false,
				overwriteResults: false,
				llmTimeoutSecs: '0',
				vitestTimeoutSecs: '60',
				cooldownTemp: String(DEFAULT_COOLDOWN_TEMP_THRESHOLD),
				test: undefined,
				category: undefined,
			}),
		).toThrow('Invalid --llm-timeout value: 0');
	});

	it('throws for invalid thinking mode', () => {
		expect(() =>
			parseRunCommandOptions({
				model: 'test-model',
				thinking: 'maybe',
				debug: false,
				compress: false,
				overwriteResults: false,
				llmTimeoutSecs: '120',
				vitestTimeoutSecs: '60',
				cooldownTemp: String(DEFAULT_COOLDOWN_TEMP_THRESHOLD),
				test: undefined,
				category: undefined,
			}),
		).toThrow('Invalid --thinking value: maybe');
	});
});

describe('parseCategoryFilter', () => {
	it('normalizes and deduplicates categories', () => {
		expect(parseCategoryFilter('Logic, logic, Refactor')).toStrictEqual(['logic', 'refactor']);
	});
});
