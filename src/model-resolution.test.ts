import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {resolveModelFromAuth, resolveRuntimeAuth} from './model-resolution.ts';

const writeAuthFile = (authPath: string): void => {
	writeFileSync(
		authPath,
		`${JSON.stringify(
			{
				version: 1,
				defaultConnectionId: 'openai:main',
				connections: [
					{
						id: 'openai:main',
						name: 'main',
						provider: 'openai',
						baseUrl: 'https://api.openai.com/v1',
						authType: 'api-key',
						apiKey: 'secret',
						createdAt: '2026-01-01T00:00:00.000Z',
						updatedAt: '2026-01-01T00:00:00.000Z',
					},
					{
						id: 'ollama:local',
						name: 'local',
						provider: 'ollama',
						baseUrl: 'http://localhost:11434/v1',
						authType: 'none',
						createdAt: '2026-01-01T00:00:00.000Z',
						updatedAt: '2026-01-01T00:00:00.000Z',
					},
				],
			},
			undefined,
			2,
		)}\n`,
		'utf8',
	);
};

describe('resolveModelFromAuth', () => {
	it('uses default connection for bare model id', () => {
		expect.assertions(3);
		const tempDir = mkdtempSync(path.join(tmpdir(), 'model-resolution-'));
		const authPath = path.join(tempDir, 'auth.json');
		writeAuthFile(authPath);

		const resolved = resolveModelFromAuth('gpt-4.1-mini', authPath);
		expect(resolved.provider).toBe('openai');
		expect(resolved.modelId).toBe('gpt-4.1-mini');
		expect(resolved.baseUrl).toBe('https://api.openai.com/v1');
	});

	it('resolves explicit provider/model syntax', () => {
		expect.assertions(3);
		const tempDir = mkdtempSync(path.join(tmpdir(), 'model-resolution-'));
		const authPath = path.join(tempDir, 'auth.json');
		writeAuthFile(authPath);

		const resolved = resolveModelFromAuth('ollama/gemma3:27b', authPath);
		expect(resolved.provider).toBe('ollama');
		expect(resolved.modelId).toBe('gemma3:27b');
		expect(resolved.authType).toBe('none');
	});

	it('derives runtime OAuth auth through the PI provider and preserves credentials', async () => {
		expect.assertions(3);
		const tempDir = mkdtempSync(path.join(tmpdir(), 'model-resolution-'));
		const authPath = path.join(tempDir, 'auth.json');
		const expires = Date.now() + 60 * 60 * 1000;
		writeFileSync(
			authPath,
			`${JSON.stringify({
				version: 1,
				defaultConnectionId: 'openai-codex:main',
				connections: [
					{
						id: 'openai-codex:main',
						name: 'main',
						provider: 'openai-codex',
						baseUrl: 'https://chatgpt.com/backend-api',
						authType: 'oauth-credentials',
						oauthProvider: 'openai-codex',
						oauthCredentials: {refresh: 'refresh-token', access: 'access-token', expires},
						createdAt: '2026-01-01T00:00:00.000Z',
						updatedAt: '2026-01-01T00:00:00.000Z',
					},
				],
			})}\n`,
			'utf8',
		);

		const resolved = resolveModelFromAuth('gpt-5.2-codex', authPath);
		const runtime = await resolveRuntimeAuth(resolved, authPath);

		expect(runtime.oauthToken).toBe('access-token');
		expect(runtime.baseUrl).toBe('https://chatgpt.com/backend-api');
		const persisted = JSON.parse(readFileSync(authPath, 'utf8')) as {connections: {oauthCredentials?: {access?: string}}[]};
		expect(persisted).toMatchObject({connections: [{oauthCredentials: {access: 'access-token'}}]});
	});
});
