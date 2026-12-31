import {STYLES, styleText} from './utils.ts';
import {formatMs} from './core/time-format.ts';
import {type Problem, type RuntimeConfig} from './types.ts';
import {writeLine} from './output.ts';

export const printRuntimeConfig = (problems: Problem[], config: RuntimeConfig): void => {
	const authMode = config.authType ?? 'unknown';
	const cooldown =
		config.cooldownTempThreshold !== undefined && config.cooldownTempThreshold > 0 ? `${config.cooldownTempThreshold}°C` : styleText('disabled', STYLES.yellow);
	const safeModelName = config.model.replaceAll(/[^a-z0-9.-]/giu, '_');
	const resultsFileName = `${safeModelName}.json${config.compress === true ? '.gz' : ''}`;
	const VALUE_COLUMN = 14;
	const formatLine = (label: string, value: string): string => `${`${label}:`.padEnd(VALUE_COLUMN, ' ')}${value}`;

	writeLine(styleText('AI Test Harness', STYLES.bold));
	writeLine(styleText('---------------', STYLES.dim));
	writeLine(formatLine('Model', styleText(config.model, STYLES.cyan)));
	writeLine(formatLine('Provider', config.provider ?? 'unknown'));
	writeLine(formatLine('Connection', config.connection ?? 'unknown'));
	writeLine(formatLine('Endpoint', config.ollamaUrl));
	writeLine(formatLine('Auth', authMode));
	writeLine(formatLine('Thinking', config.thinking ?? 'off'));
	writeLine(formatLine('LLM timeout', formatMs(config.llmTimeoutSecs * 1000)));
	writeLine(formatLine('Test timeout', formatMs(config.vitestTimeoutSecs * 1000)));
	writeLine(formatLine('Cooldown', cooldown));
	writeLine(formatLine('Debug', config.debug ? styleText('enabled', STYLES.yellow) : 'disabled'));
	writeLine(formatLine('Compression', config.compress === true ? styleText('enabled', STYLES.yellow) : 'disabled'));
	writeLine(formatLine('Overwrite', config.overwriteResults === true ? styleText('enabled', STYLES.yellow) : 'disabled'));
	writeLine(formatLine('Results file', resultsFileName));
	writeLine(
		formatLine('Categories', Array.isArray(config.selectedCategories) && config.selectedCategories.length > 0 ? config.selectedCategories.join(', ') : 'all'),
	);
	writeLine(formatLine('Problems', `${problems.length}`));
	writeLine('');
};
