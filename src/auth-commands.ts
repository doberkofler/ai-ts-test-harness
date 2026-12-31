import {stdin as input, stdout as output} from 'node:process';
import {createInterface} from 'node:readline/promises';
import OpenAI from 'openai';
import {createModels, type AuthEvent, type AuthInteraction, type AuthPrompt} from '@earendil-works/pi-ai';
import {getAuthConfigPath} from './config.ts';
import {loginWithOpenRouterOAuth, openBrowserUrl} from './openrouter-oauth.ts';
import {
	getDefaultConnection,
	loadAuthStore,
	removeConnection,
	saveAuthStore,
	setDefaultConnection,
	type StoredOAuthCredentials,
	type UpsertConnectionInput,
	upsertConnection,
} from './auth-store.ts';
import {getPiProviderById, getProviderById, getProviders, type ProviderDefinition, type ProviderId} from './provider-registry.ts';
import {writeLine} from './output.ts';

type LoginOptions = {
	apiKey?: string;
	oauthToken?: string;
	oauth?: boolean;
	url?: string;
	name?: string;
	defaultModel?: string;
	setDefault?: boolean;
};

const createPrompt = (): ReturnType<typeof createInterface> => createInterface({input, output});

const isOAuthCapableProvider = (provider: ProviderDefinition): boolean => provider.auth === 'oauth' || provider.auth === 'oauth-or-api-key';

const pickProviderInteractively = async (options: {oauthOnly?: boolean} = {}): Promise<ProviderDefinition> => {
	if (!input.isTTY || !output.isTTY) {
		throw new TypeError('Provider is required in non-interactive mode. Example: `ai-ts-test-harness login ollama --url http://localhost:11434/v1`.');
	}

	const providers = options.oauthOnly === true ? getProviders().filter((provider) => isOAuthCapableProvider(provider)) : getProviders();
	if (providers.length === 0) {
		throw new TypeError('No OAuth-capable providers are configured.');
	}

	writeLine(options.oauthOnly === true ? 'Available OAuth providers:' : 'Available providers:');
	for (const provider of providers) {
		writeLine(`- ${provider.id} (${provider.name})`);
	}

	const prompt = createPrompt();
	try {
		const rawAnswer = await prompt.question('Provider: ');
		const answer = rawAnswer.trim().toLowerCase();
		const selected = getProviderById(answer);
		if (!selected) {
			throw new TypeError(`Unknown provider: ${answer}`);
		}
		return selected;
	} finally {
		prompt.close();
	}
};

const promptForSecret = async (message: string): Promise<string> => {
	if (!input.isTTY || !output.isTTY) {
		throw new TypeError('Missing required credential in non-interactive mode. Provide it with command-line options.');
	}

	const prompt = createPrompt();
	try {
		const rawAnswer = await prompt.question(message);
		const answer = rawAnswer.trim();
		if (!answer) {
			throw new TypeError('Credential must not be empty.');
		}
		return answer;
	} finally {
		prompt.close();
	}
};

const promptForAuthChoice = async (): Promise<'oauth' | 'api-key'> => {
	if (!input.isTTY || !output.isTTY) {
		throw new TypeError('Missing credentials in non-interactive mode. Provide --api-key, --oauth-token, or --oauth.');
	}

	const prompt = createPrompt();
	try {
		const rawAnswer = await prompt.question('Authentication method (oauth/api-key) [oauth]: ');
		const answer = rawAnswer.trim().toLowerCase();
		if (answer.length === 0 || answer === 'oauth') {
			return 'oauth';
		}
		if (answer === 'api-key') {
			return 'api-key';
		}

		throw new TypeError('Invalid auth method. Use "oauth" or "api-key".');
	} finally {
		prompt.close();
	}
};

const promptForOAuth = async (authPrompt: AuthPrompt): Promise<string> => {
	if (!input.isTTY || !output.isTTY) {
		throw new TypeError('OAuth login requires an interactive terminal.');
	}

	if (authPrompt.type === 'select') {
		for (const option of authPrompt.options) {
			writeLine(`- ${option.id}: ${option.label}${typeof option.description === 'string' ? ` (${option.description})` : ''}`);
		}
	}

	const firstOption = authPrompt.type === 'select' ? authPrompt.options[0] : undefined;
	const defaultValue = typeof firstOption === 'undefined' ? undefined : firstOption.id;
	const placeholder = authPrompt.type === 'select' ? defaultValue : authPrompt.placeholder;
	const suffix = typeof placeholder === 'string' && placeholder.length > 0 ? ` [${placeholder}]` : '';
	const prompt = createPrompt();
	try {
		const rawAnswer = await prompt.question(`${authPrompt.message}${suffix}: `, {signal: authPrompt.signal});
		const answer = rawAnswer.trim();
		if (answer.length > 0) {
			return answer;
		}
		if (typeof defaultValue === 'string') {
			return defaultValue;
		}
		return '';
	} finally {
		prompt.close();
	}
};

const notifyOAuth = (event: AuthEvent): void => {
	switch (event.type) {
		case 'auth_url': {
			writeLine(`Open this URL to authenticate:\n${event.url}`);
			if (typeof event.instructions === 'string' && event.instructions.length > 0) {
				writeLine(event.instructions);
			}
			openBrowserUrl(event.url);
			break;
		}
		case 'device_code': {
			writeLine(`Enter code ${event.userCode} at ${event.verificationUri}.`);
			openBrowserUrl(event.verificationUri);
			break;
		}
		case 'info': {
			writeLine(event.message);
			for (const link of event.links ?? []) {
				writeLine(`${link.label ?? 'More information'}: ${link.url}`);
			}
			break;
		}
		case 'progress': {
			writeLine(event.message);
			break;
		}
		default: {
			throw new TypeError('Unknown OAuth event.');
		}
	}
};

const loginWithPiOAuthProvider = async (providerId: string): Promise<StoredOAuthCredentials> => {
	const provider = getPiProviderById(providerId);
	if (typeof provider === 'undefined') {
		throw new TypeError(`OAuth provider ${providerId} is not available.`);
	}
	if (typeof provider.auth.oauth === 'undefined') {
		throw new TypeError(`OAuth provider ${providerId} is not available.`);
	}

	const models = createModels();
	models.setProvider(provider);
	const interaction: AuthInteraction = {
		prompt: promptForOAuth,
		notify: notifyOAuth,
	};
	const credential = await models.login(providerId, 'oauth', interaction);
	if (credential.type !== 'oauth') {
		throw new TypeError(`OAuth provider ${providerId} returned an invalid credential.`);
	}

	return credential;
};

const optionalDefaultModel = (options: LoginOptions): {defaultModel?: string} => {
	const value = typeof options.defaultModel === 'string' ? options.defaultModel.trim() : '';
	return value.length > 0 ? {defaultModel: value} : {};
};

const trimmedOrFallback = (value: string | undefined, fallback: string): string => {
	const trimmed = typeof value === 'string' ? value.trim() : '';
	return trimmed.length > 0 ? trimmed : fallback;
};

const shouldUseOAuthFlow = async (options: LoginOptions): Promise<boolean> => {
	if (options.oauth === true) {
		return true;
	}
	if (!input.isTTY || !output.isTTY) {
		return false;
	}
	return (await promptForAuthChoice()) === 'oauth';
};

const throwUnsupportedOAuthError = (provider: ProviderDefinition): never => {
	if (provider.id === 'openai') {
		throw new TypeError(
			'OpenAI subscription OAuth uses `openai-codex`. Run `ai-ts-test-harness login openai-codex --oauth`, or use `ai-ts-test-harness login openai --api-key` for API keys.',
		);
	}
	throw new TypeError(`Provider ${provider.id} does not support OAuth login.`);
};

const buildConnectionBase = (
	provider: ProviderDefinition,
	options: LoginOptions,
): {
	provider: ProviderDefinition['id'];
	name: string;
	baseUrl: string;
	defaultModel?: string;
} => ({
	provider: provider.id,
	name: trimmedOrFallback(options.name, provider.id),
	baseUrl: trimmedOrFallback(options.url, provider.defaultBaseUrl),
	...optionalDefaultModel(options),
});

const buildConnectionInput = async (provider: ProviderDefinition, options: LoginOptions): Promise<UpsertConnectionInput> => {
	const base = buildConnectionBase(provider, options);

	if (provider.auth === 'none') {
		return {...base, authType: 'none'};
	}

	if (provider.auth === 'api-key' && options.oauth === true) {
		throwUnsupportedOAuthError(provider);
	}

	if (provider.auth === 'oauth') {
		const oauthCredentials = await loginWithPiOAuthProvider(provider.id);
		return {...base, authType: 'oauth-credentials', oauthProvider: provider.id, oauthCredentials};
	}

	const providedOAuthToken = typeof options.oauthToken === 'string' ? options.oauthToken.trim() : '';
	if (providedOAuthToken.length > 0) {
		return {...base, authType: 'oauth-token', oauthToken: providedOAuthToken};
	}

	if (provider.auth === 'oauth-or-api-key' && (await shouldUseOAuthFlow(options))) {
		const oauthResult = await loginWithOpenRouterOAuth();
		return {...base, authType: 'api-key', apiKey: oauthResult.apiKey};
	}

	const providedApiKey = typeof options.apiKey === 'string' ? options.apiKey.trim() : '';
	const apiKey = providedApiKey.length > 0 ? providedApiKey : await promptForSecret('API key: ');
	return {...base, authType: 'api-key', apiKey};
};

export const loginCommand = async (providerArg: string | undefined, options: LoginOptions): Promise<void> => {
	const provider =
		typeof providerArg === 'string' ? getProviderById(providerArg.trim().toLowerCase()) : await pickProviderInteractively({oauthOnly: options.oauth === true});
	if (!provider) {
		throw new TypeError(`Unknown provider: ${providerArg}`);
	}

	const connectionInput = await buildConnectionInput(provider, options);
	const store = loadAuthStore(getAuthConfigPath());
	const next = upsertConnection(store, connectionInput, {setAsDefault: options.setDefault === true});
	saveAuthStore(next, getAuthConfigPath());

	const defaultConnection = getDefaultConnection(next);
	const isDefault = typeof defaultConnection !== 'undefined' && defaultConnection.provider === provider.id && defaultConnection.name === connectionInput.name;
	writeLine(`Saved connection ${connectionInput.name} (${provider.id})${isDefault ? ' as default' : ''} at ${getAuthConfigPath()}.`);
};

export const logoutCommand = (identifier: string | undefined): void => {
	if (typeof identifier !== 'string' || identifier.trim().length === 0) {
		throw new TypeError('Please provide a provider or connection name. Example: `ai-ts-test-harness logout ollama`.');
	}

	const store = loadAuthStore(getAuthConfigPath());
	const next = removeConnection(store, identifier.trim());
	saveAuthStore(next, getAuthConfigPath());
	writeLine(`Removed connection matching ${identifier.trim()}.`);
};

export const authListCommand = (): void => {
	const store = loadAuthStore(getAuthConfigPath());
	if (store.connections.length === 0) {
		writeLine('No saved connections. Run `ai-ts-test-harness login` first.');
		return;
	}

	const defaultConnection = getDefaultConnection(store);
	for (const connection of store.connections) {
		const marker = typeof defaultConnection !== 'undefined' && defaultConnection.id === connection.id ? '*' : ' ';
		const authLabel = connection.authType === 'none' ? 'none' : connection.authType;
		const modelSuffix = typeof connection.defaultModel === 'string' ? ` default-model=${connection.defaultModel}` : '';
		writeLine(`${marker} ${connection.name} provider=${connection.provider} auth=${authLabel} url=${connection.baseUrl}${modelSuffix}`);
	}
};

export const authUseCommand = (identifier: string): void => {
	const trimmed = identifier.trim();
	if (!trimmed) {
		throw new TypeError('Please provide a connection identifier.');
	}

	const store = loadAuthStore(getAuthConfigPath());
	const next = setDefaultConnection(store, trimmed);
	saveAuthStore(next, getAuthConfigPath());
	writeLine(`Default connection set to ${trimmed}.`);
};

type ModelListEntry = {
	provider: ProviderId;
	connection: string;
	models: string[];
	error?: string;
};

const listConnectionModels = async (connection: {
	provider: ProviderId;
	name: string;
	baseUrl: string;
	authType: 'none' | 'api-key' | 'oauth-token' | 'oauth-credentials';
	apiKey?: string;
	oauthToken?: string;
	oauthCredentials?: StoredOAuthCredentials;
}): Promise<ModelListEntry> => {
	const piProvider = getPiProviderById(connection.provider);
	if (typeof piProvider !== 'undefined') {
		const {provider} = connection;
		const models = piProvider
			.getModels()
			.map((model) => `${provider}/${model.id}`)
			.sort((left, right) => left.localeCompare(right));
		return {
			provider,
			connection: connection.name,
			models,
		};
	}

	try {
		const oauthCredentialsAccess = typeof connection.oauthCredentials === 'undefined' ? undefined : connection.oauthCredentials.access;
		const apiKey =
			connection.authType === 'api-key'
				? connection.apiKey
				: connection.authType === 'oauth-token'
					? connection.oauthToken
					: connection.authType === 'oauth-credentials'
						? oauthCredentialsAccess
						: undefined;
		const client = new OpenAI({
			baseURL: connection.baseUrl,
			apiKey: apiKey ?? 'ollama',
			maxRetries: 0,
		});
		const response = await client.models.list();
		const models = response.data.map((entry) => `${connection.provider}/${entry.id}`).sort((left, right) => left.localeCompare(right));
		return {
			provider: connection.provider,
			connection: connection.name,
			models,
		};
	} catch (error) {
		return {
			provider: connection.provider,
			connection: connection.name,
			models: [],
			error: error instanceof Error ? error.message : String(error),
		};
	}
};

export const modelsCommand = async (search: string | undefined): Promise<void> => {
	const store = loadAuthStore(getAuthConfigPath());
	if (store.connections.length === 0) {
		writeLine('No saved connections. Run `ai-ts-test-harness login` first.');
		return;
	}

	const entries = await Promise.all(store.connections.map(listConnectionModels));
	const needle = typeof search === 'string' && search.trim().length > 0 ? search.trim().toLowerCase() : undefined;
	for (const entry of entries) {
		if (entry.models.length === 0) {
			const suffix = typeof entry.error === 'string' ? ` (${entry.error})` : '';
			writeLine(`${entry.connection} [${entry.provider}] no model list available${suffix}`);
			continue;
		}

		const visibleModels = typeof needle === 'string' ? entry.models.filter((model) => model.toLowerCase().includes(needle)) : entry.models;
		for (const model of visibleModels) {
			writeLine(model);
		}
	}
};
