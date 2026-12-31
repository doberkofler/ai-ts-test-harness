import {type Command} from 'commander';
import {type CliOpts, createCliProgram, registerGlobalCliOptions, normalizeCliOpts} from './cli-options.ts';
import {toReportCommandOptions, toRunCommandOptions, toValidateCommandOptions} from './command-options.ts';
import {authListCommand, authUseCommand, loginCommand, logoutCommand, modelsCommand} from './auth-commands.ts';
import {printRuntimeConfig} from './print-runtime-config.ts';
import {reportCommand} from './report.ts';
import {type RunContext, createRerunFailedContext, createRunContext, runCommandWithContext} from './run.ts';
import {validateCommand} from './validate.ts';
import {writeErrorLine} from './output.ts';

export const toCliErrorMessage = (error: unknown): string => {
	if (error instanceof Error && typeof error.message === 'string' && error.message.length > 0) {
		return error.message;
	}

	const fallback = String(error);
	return fallback.length > 0 ? fallback : 'Unexpected error';
};

const requireCliOpts = (rawOptions: unknown): CliOpts => {
	const opts = normalizeCliOpts(rawOptions);
	if (typeof opts === 'undefined') {
		throw new TypeError('Invalid CLI options');
	}
	return opts;
};

const executeRunContext = async (context: RunContext): Promise<void> => {
	printRuntimeConfig(context.problems, context.runtimeConfig);
	await runCommandWithContext(context);
};

type LoginActionOptions = {
	apiKey?: string;
	oauthToken?: string;
	oauth?: boolean;
	url?: string;
	name?: string;
	defaultModel?: string;
	default?: boolean;
};

const toLoginOptions = (
	options: LoginActionOptions,
): {
	apiKey?: string;
	oauthToken?: string;
	oauth?: boolean;
	url?: string;
	name?: string;
	defaultModel?: string;
	setDefault?: boolean;
} => ({
	...(typeof options.apiKey === 'string' ? {apiKey: options.apiKey} : {}),
	...(typeof options.oauthToken === 'string' ? {oauthToken: options.oauthToken} : {}),
	...(options.oauth === true ? {oauth: true} : {}),
	...(typeof options.url === 'string' ? {url: options.url} : {}),
	...(typeof options.name === 'string' ? {name: options.name} : {}),
	...(typeof options.defaultModel === 'string' ? {defaultModel: options.defaultModel} : {}),
	...(options.default === true ? {setDefault: true} : {}),
});

const registerLoginCommand = (program: Command, markExecuted: () => void): void => {
	program
		.command('login [provider]')
		.description('Create or update a provider connection')
		.option('--api-key <key>', 'API key for the provider')
		.option('--oauth-token <token>', 'OAuth token for the provider')
		.option('--oauth', 'Use browser OAuth flow when supported', false)
		.option('--url <url>', 'Provider endpoint URL')
		.option('--name <name>', 'Connection name (defaults to provider id)')
		.option('--default-model <model>', 'Default model for this connection')
		.option('--default', 'Set this connection as default', false)
		.action(async (provider: string | undefined, options: LoginActionOptions) => {
			markExecuted();
			await loginCommand(provider, toLoginOptions(options));
		});
};

const registerAuthCommands = (program: Command, markExecuted: () => void): void => {
	program
		.command('logout <connection>')
		.description('Remove a provider connection')
		.action((connection: string) => {
			markExecuted();
			logoutCommand(connection);
		});

	const authCommand = program.command('auth').description('Manage authentication connections');
	authCommand
		.command('list')
		.description('List saved provider connections')
		.action(() => {
			markExecuted();
			authListCommand();
		});

	authCommand
		.command('use <connection>')
		.description('Set default provider connection')
		.action((connection: string) => {
			markExecuted();
			authUseCommand(connection);
		});
};

const registerModelsCommand = (program: Command, markExecuted: () => void): void => {
	program
		.command('models [search]')
		.description('List models available for saved connections')
		.action(async (search: string | undefined) => {
			markExecuted();
			await modelsCommand(search);
		});
};

const registerRunCommands = (program: Command, markExecuted: () => void): void => {
	program
		.command('run')
		.description('Run tests')
		.action(async () => {
			markExecuted();
			const opts = requireCliOpts(program.optsWithGlobals());
			await executeRunContext(createRunContext(toRunCommandOptions(opts)));
		});

	program
		.command('validate')
		.description('Validate problem tests against optional solutions')
		.action(async () => {
			markExecuted();
			const opts = requireCliOpts(program.optsWithGlobals());
			await validateCommand(toValidateCommandOptions(opts));
		});

	program
		.command('report')
		.description('Rebuild reports for latest model result files')
		.action(() => {
			markExecuted();
			const opts = requireCliOpts(program.optsWithGlobals());
			reportCommand({
				...toReportCommandOptions(opts),
				allModels: program.getOptionValueSource('model') !== 'cli',
			});
		});

	program
		.command('rerun-failed')
		.description('Re-run only problems that failed in previous run for this model')
		.action(async () => {
			markExecuted();
			const opts = requireCliOpts(program.optsWithGlobals());
			await executeRunContext(createRerunFailedContext(toRunCommandOptions(opts)));
		});
};

const registerDefaultAction = (program: Command, hasExecuted: () => boolean): void => {
	program.action(async () => {
		if (hasExecuted()) {
			return;
		}

		const opts = requireCliOpts(program.opts());
		await executeRunContext(createRunContext(toRunCommandOptions(opts)));
	});
};

const main = async (): Promise<void> => {
	const program = createCliProgram();
	registerGlobalCliOptions(program);

	let commandExecuted = false;
	const markExecuted = (): void => {
		commandExecuted = true;
	};

	registerLoginCommand(program, markExecuted);
	registerAuthCommands(program, markExecuted);
	registerModelsCommand(program, markExecuted);
	registerRunCommands(program, markExecuted);
	registerDefaultAction(program, () => commandExecuted);

	await program.parseAsync(process.argv);
};

const isEntrypoint = process.argv[1] === import.meta.filename;
if (isEntrypoint) {
	await main().catch((error: unknown) => {
		writeErrorLine(toCliErrorMessage(error));
		process.exitCode = 1;
	});
}
