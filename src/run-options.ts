import {parseIntOption, parseRequiredOption} from './core/parsing.ts';

export type RunCommandOptions = {
	model: string;
	thinking?: string;
	debug: boolean;
	compress: boolean;
	overwriteResults: boolean;
	llmTimeoutSecs: string;
	vitestTimeoutSecs: string;
	cooldownTemp: string;
	test: string | undefined;
	category: string | undefined;
};

export type ParsedRunCommandOptions = {
	model: string;
	thinking: 'on' | 'off';
	debug: boolean;
	compress: boolean;
	overwriteResults: boolean;
	llmTimeoutSecs: number;
	vitestTimeoutSecs: number;
	cooldownTemp: number;
	test: string | undefined;
	category: string | undefined;
};

export const parseRunCommandOptions = (options: RunCommandOptions): ParsedRunCommandOptions => {
	const llmTimeoutSecs = parseIntOption(options.llmTimeoutSecs, {optionName: '--llm-timeout', minimum: 1});
	const vitestTimeoutSecs = parseIntOption(options.vitestTimeoutSecs, {optionName: '--vitest-timeout', minimum: 1});
	const cooldownTemp = parseIntOption(options.cooldownTemp, {optionName: '--cooldown-temp', minimum: 0});
	const thinking = options.thinking ?? 'off';
	if (thinking !== 'on' && thinking !== 'off') {
		throw new TypeError(`Invalid --thinking value: ${thinking}`);
	}
	parseRequiredOption(options.model, '--model');

	return {
		model: options.model,
		thinking,
		debug: options.debug,
		compress: options.compress,
		overwriteResults: options.overwriteResults,
		llmTimeoutSecs,
		vitestTimeoutSecs,
		cooldownTemp,
		test: options.test,
		category: options.category,
	};
};
