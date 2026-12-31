import {describe, expect, it} from 'vitest';
import {toReportCommandOptions, toRunCommandOptions, toValidateCommandOptions} from './command-options.ts';
import {normalizeCliOpts, type CliOpts} from './cli-options.ts';
import {DEFAULT_COOLDOWN_TEMP_THRESHOLD} from './config.ts';

describe('normalizeCliOpts', () => {
	it('maps commander option keys to internal option names', () => {
		const normalized = normalizeCliOpts({
			model: 'test-model',
			thinking: 'on',
			debug: true,
			compress: true,
			llmTimeout: '75',
			vitestTimeout: '90',
			cooldownTemp: String(DEFAULT_COOLDOWN_TEMP_THRESHOLD),
		});

		expect(normalized).toStrictEqual({
			model: 'test-model',
			thinking: 'on',
			debug: true,
			compress: true,
			overwriteResults: false,
			llmTimeout: '75',
			vitestTimeout: '90',
			cooldownTemp: String(DEFAULT_COOLDOWN_TEMP_THRESHOLD),
			llmTimeoutSecs: '75',
			vitestTimeoutSecs: '90',
		});
	});

	it('forces cooldown off when --no-cooldown is set', () => {
		const normalized = normalizeCliOpts({
			model: 'test-model',
			debug: false,
			compress: false,
			llmTimeout: '75',
			vitestTimeout: '90',
			cooldownTemp: String(DEFAULT_COOLDOWN_TEMP_THRESHOLD),
			cooldown: false,
		});

		expect(normalized).toStrictEqual({
			model: 'test-model',
			thinking: 'off',
			debug: false,
			compress: false,
			overwriteResults: false,
			llmTimeout: '75',
			vitestTimeout: '90',
			cooldownTemp: '0',
			cooldown: false,
			llmTimeoutSecs: '75',
			vitestTimeoutSecs: '90',
		});
	});

	it('returns undefined for invalid option shape', () => {
		expect(normalizeCliOpts({debug: true})).toBeUndefined();
	});
});

describe('command option mappers', () => {
	it('maps cli options for run/validate/report command handlers', () => {
		const opts: CliOpts = {
			model: 'model-a',
			thinking: 'off',
			debug: false,
			compress: true,
			overwriteResults: true,
			llmTimeoutSecs: '120',
			vitestTimeoutSecs: '60',
			cooldownTemp: '0',
			htmlOutput: 'results.html',
			test: 'fizzbuzz',
			category: 'logic',
		};

		expect(toRunCommandOptions(opts)).toStrictEqual({
			model: 'model-a',
			thinking: 'off',
			debug: false,
			compress: true,
			overwriteResults: true,
			llmTimeoutSecs: '120',
			vitestTimeoutSecs: '60',
			cooldownTemp: '0',
			test: 'fizzbuzz',
			category: 'logic',
		});

		expect(toValidateCommandOptions(opts)).toStrictEqual({
			test: 'fizzbuzz',
			category: 'logic',
			debug: false,
		});

		expect(toReportCommandOptions(opts)).toStrictEqual({
			model: 'model-a',
			htmlOutput: 'results.html',
		});
	});
});
