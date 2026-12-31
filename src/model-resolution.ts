import {type ExecuteRunOptions} from './run-execution.ts';
import {getAuthConfigPath} from './config.ts';
import {createModels, InMemoryCredentialStore} from '@earendil-works/pi-ai';
import {z} from 'zod';
import {getConnectionByProvider, getDefaultConnection, loadAuthStore, saveAuthStore, type StoredOAuthCredentials, upsertConnection} from './auth-store.ts';
import {getPiProviderById, getProviderById, type ProviderId} from './provider-registry.ts';

export type ResolvedModel = {
	connectionId: string;
	provider: ProviderId;
	requestedModel: string;
	resolvedModel: string;
	modelId: string;
	connectionName: string;
	baseUrl: string;
	authType: 'none' | 'api-key' | 'oauth-token' | 'oauth-credentials';
	apiKey?: string;
	oauthToken?: string;
	oauthProvider?: string;
	oauthCredentials?: StoredOAuthCredentials;
};

const splitProviderModel = (model: string): {provider: ProviderId; model: string} | undefined => {
	const slashIndex = model.indexOf('/');
	if (slashIndex <= 0 || slashIndex >= model.length - 1) {
		return undefined;
	}

	const providerCandidate = model.slice(0, slashIndex);
	const modelId = model.slice(slashIndex + 1);
	if (typeof getProviderById(providerCandidate) === 'undefined') {
		return undefined;
	}

	return {
		provider: providerCandidate,
		model: modelId,
	};
};

export const resolveModelFromAuth = (requestedModel: string, authPath: string = getAuthConfigPath()): ResolvedModel => {
	const store = loadAuthStore(authPath);
	const providerModel = splitProviderModel(requestedModel);
	const selectedConnection = providerModel ? getConnectionByProvider(store, providerModel.provider) : getDefaultConnection(store);

	if (!selectedConnection) {
		throw new TypeError('No configured connections found. Run `ai-ts-test-harness login` first.');
	}

	const provider = providerModel ? providerModel.provider : selectedConnection.provider;
	const providerDefinition = getProviderById(provider);
	if (!providerDefinition) {
		throw new TypeError(`Unknown provider: ${provider}`);
	}

	const resolvedModelId = providerModel ? providerModel.model : requestedModel;
	const resolvedModel = `${provider}/${resolvedModelId}`;

	if ((providerDefinition.auth === 'api-key' || providerDefinition.auth === 'oauth-or-api-key') && selectedConnection.authType === 'none') {
		throw new TypeError(`Connection ${selectedConnection.name} requires an API key. Run \`ai-ts-test-harness login ${provider}\`.`);
	}
	if (providerDefinition.auth === 'oauth' && selectedConnection.authType !== 'oauth-credentials') {
		throw new TypeError(`Connection ${selectedConnection.name} requires OAuth login. Run \`ai-ts-test-harness login ${provider} --oauth\`.`);
	}

	return {
		connectionId: selectedConnection.id,
		provider,
		requestedModel,
		resolvedModel,
		modelId: resolvedModelId,
		connectionName: selectedConnection.name,
		baseUrl: selectedConnection.baseUrl,
		authType: selectedConnection.authType,
		...(selectedConnection.authType === 'api-key' ? {apiKey: selectedConnection.apiKey} : {}),
		...(selectedConnection.authType === 'oauth-token' ? {oauthToken: selectedConnection.oauthToken} : {}),
		...(selectedConnection.authType === 'oauth-credentials'
			? {oauthProvider: selectedConnection.oauthProvider, oauthCredentials: selectedConnection.oauthCredentials}
			: {}),
	};
};

const toStoredOAuthCredentials = (value: unknown): StoredOAuthCredentials => {
	const schema = z
		.object({
			refresh: z.string().min(1),
			access: z.string().min(1),
			expires: z.number(),
		})
		.catchall(z.unknown());
	const parsed = schema.safeParse(value);
	if (!parsed.success) {
		throw new TypeError('OAuth credential refresh returned invalid payload.');
	}

	return parsed.data;
};

const requireOAuthProvider = (resolvedModel: ResolvedModel): NonNullable<ReturnType<typeof getPiProviderById>> => {
	if (typeof resolvedModel.oauthProvider !== 'string') {
		throw new TypeError(`Connection ${resolvedModel.connectionName} is missing OAuth credential metadata.`);
	}

	const provider = getPiProviderById(resolvedModel.oauthProvider);
	if (typeof provider?.auth.oauth === 'undefined') {
		throw new TypeError(`OAuth provider ${resolvedModel.oauthProvider} is not available.`);
	}

	return provider;
};

const requireOAuthCredentials = (resolvedModel: ResolvedModel): StoredOAuthCredentials => {
	const credentials = resolvedModel.oauthCredentials;
	if (typeof credentials === 'undefined') {
		throw new TypeError(`Connection ${resolvedModel.connectionName} is missing OAuth credential metadata.`);
	}
	if (typeof credentials.refresh !== 'string' || typeof credentials.access !== 'string' || typeof credentials.expires !== 'number') {
		throw new TypeError(`Connection ${resolvedModel.connectionName} has invalid OAuth credentials.`);
	}

	return credentials;
};

const persistRefreshedCredentials = (resolvedModel: ResolvedModel, nextCredentials: StoredOAuthCredentials, authPath: string): void => {
	const store = loadAuthStore(authPath);
	const matchingConnection = store.connections.find((connection) => connection.id === resolvedModel.connectionId);
	if (matchingConnection?.authType !== 'oauth-credentials') {
		return;
	}

	const nextStore = upsertConnection(
		store,
		{
			id: matchingConnection.id,
			provider: matchingConnection.provider,
			name: matchingConnection.name,
			baseUrl: matchingConnection.baseUrl,
			authType: 'oauth-credentials',
			oauthProvider: matchingConnection.oauthProvider,
			oauthCredentials: nextCredentials,
			...(typeof matchingConnection.defaultModel === 'string' ? {defaultModel: matchingConnection.defaultModel} : {}),
		},
		{setAsDefault: false},
	);
	saveAuthStore(nextStore, authPath);
};

export const resolveRuntimeAuth = async (resolvedModel: ResolvedModel, authPath: string = getAuthConfigPath()): Promise<ResolvedModel> => {
	if (resolvedModel.authType !== 'oauth-credentials') {
		return resolvedModel;
	}

	const provider = requireOAuthProvider(resolvedModel);
	const {oauthProvider} = resolvedModel;
	if (typeof oauthProvider !== 'string') {
		throw new TypeError(`Connection ${resolvedModel.connectionName} is missing OAuth credential metadata.`);
	}
	const {refresh, access, expires} = requireOAuthCredentials(resolvedModel);
	const credentialStore = new InMemoryCredentialStore();
	await credentialStore.modify(oauthProvider, async () => {
		await Promise.resolve();
		return {
			...resolvedModel.oauthCredentials,
			refresh,
			access,
			expires,
			type: 'oauth',
		};
	});
	const models = createModels({credentials: credentialStore});
	models.setProvider(provider);
	const authResult = await models.getAuth(oauthProvider);
	if (typeof authResult === 'undefined' || typeof authResult.auth.apiKey !== 'string') {
		throw new TypeError(`No OAuth credentials found for ${oauthProvider}. Run \`ai-ts-test-harness login ${resolvedModel.provider} --oauth\`.`);
	}

	const nextCredentials = toStoredOAuthCredentials(await credentialStore.read(oauthProvider));
	persistRefreshedCredentials(resolvedModel, nextCredentials, authPath);

	return {
		...resolvedModel,
		baseUrl: authResult.auth.baseUrl ?? resolvedModel.baseUrl,
		oauthCredentials: nextCredentials,
		oauthToken: authResult.auth.apiKey,
	};
};

export const toExecuteRunOptions = (
	baseOptions: Omit<ExecuteRunOptions, 'ollamaUrl' | 'apiKey' | 'oauthToken' | 'model'>,
	resolvedModel: ResolvedModel,
): ExecuteRunOptions => {
	const oauthToken =
		typeof resolvedModel.oauthToken === 'string'
			? resolvedModel.oauthToken
			: resolvedModel.authType === 'oauth-credentials' && typeof resolvedModel.oauthCredentials !== 'undefined'
				? resolvedModel.oauthCredentials.access
				: undefined;

	return {
		...baseOptions,
		model: resolvedModel.modelId,
		provider: resolvedModel.provider,
		ollamaUrl: resolvedModel.baseUrl,
		...(typeof resolvedModel.apiKey === 'string' ? {apiKey: resolvedModel.apiKey} : {}),
		...(typeof oauthToken === 'string' ? {oauthToken} : {}),
	};
};
