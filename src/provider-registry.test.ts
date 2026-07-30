import {describe, expect, it} from 'vitest';
import {getPiProviderById, getProviderById} from './provider-registry.ts';

const openaiCodexProvider = getPiProviderById('openai-codex');
if (typeof openaiCodexProvider === 'undefined') {
	throw new TypeError('OpenAI Codex provider is missing.');
}

describe('provider registry', () => {
	it('derives provider metadata and authentication from PI providers', () => {
		expect.assertions(2);
		expect(getProviderById('openai')).toMatchObject({
			name: 'OpenAI',
			auth: 'api-key',
			defaultBaseUrl: 'https://api.openai.com/v1',
		});
		expect(getProviderById('openai-codex')).toMatchObject({
			name: 'OpenAI Codex',
			auth: 'oauth',
			defaultBaseUrl: 'https://chatgpt.com/backend-api',
		});
	});

	it('exposes the canonical PI provider and model catalog', () => {
		expect.assertions(3);

		expect(openaiCodexProvider.auth.oauth).toBeDefined();
		expect(openaiCodexProvider.getModels().length).toBeGreaterThan(0);
		expect(getPiProviderById('ollama')).toBeUndefined();
	});
});
