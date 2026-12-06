import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class ShareglintApi implements ICredentialType {
	name = 'shareglintApi';

	displayName = 'Shareglint API';

	icon: Icon = { light: 'file:../icons/shareglint.svg', dark: 'file:../icons/shareglint.dark.svg' };

	documentationUrl = 'https://shareglint.com/docs';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description: 'Key generated in the Shareglint dashboard. Starts with sk_live_.',
		},
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			default: 'https://shareglint.com/v1',
			description: 'Change only if you run your own Shareglint instance',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: { Authorization: '=Bearer {{$credentials.apiKey}}' },
		},
	};

	// n8n shows "Connection tested successfully" only once this passes — a typo
	// in the key shows up right away, not on the first workflow run at 3 a.m.
	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl}}',
			url: '/account/usage',
			method: 'GET',
		},
	};
}
