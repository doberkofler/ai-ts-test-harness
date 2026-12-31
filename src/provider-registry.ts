import {DEFAULT_OLLAMA_URL} from './config.ts';
import {type Provider} from '@earendil-works/pi-ai';
import {builtinProviders} from '@earendil-works/pi-ai/providers/all';

export type ProviderId = string;

type ProviderAuthKind = 'none' | 'api-key' | 'oauth' | 'oauth-or-api-key';

export type ProviderDefinition = {
	id: ProviderId;
	name: string;
	auth: ProviderAuthKind;
	defaultBaseUrl: string;
};

const piProviderList = builtinProviders();
const piProviderById = new Map<string, Provider>(piProviderList.map((provider) => [provider.id, provider]));

const piProviders: ProviderDefinition[] = piProviderList.map((provider) => {
	const models = provider.getModels();
	const [firstModel] = models;
	const modelBaseUrl = typeof firstModel === 'undefined' ? undefined : firstModel.baseUrl;
	const defaultBaseUrl = provider.baseUrl ?? modelBaseUrl ?? 'https://api.openai.com/v1';
	// PI now exposes OAuth for the `openai` provider as well, but this harness keeps
	// API-key login for `openai` and uses `openai-codex` for subscription OAuth.
	const auth: ProviderAuthKind =
		provider.id === 'openrouter' ? 'oauth-or-api-key' : typeof provider.auth.oauth === 'undefined' || provider.id === 'openai' ? 'api-key' : 'oauth';

	return {
		id: provider.id,
		name: provider.name,
		auth,
		defaultBaseUrl,
	};
});

const PROVIDERS: readonly ProviderDefinition[] = [
	{
		id: 'ollama',
		name: 'Ollama',
		auth: 'none',
		defaultBaseUrl: DEFAULT_OLLAMA_URL,
	},
	...piProviders,
];

const providerById = new Map<string, ProviderDefinition>(PROVIDERS.map((provider) => [provider.id, provider]));

export const getProviders = (): readonly ProviderDefinition[] => PROVIDERS;

export const getProviderById = (providerId: string): ProviderDefinition | undefined => providerById.get(providerId);

export const getPiProviderById = (providerId: string): Provider | undefined => piProviderById.get(providerId);
