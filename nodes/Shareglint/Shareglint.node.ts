import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { createHmac } from 'node:crypto';

/**
 * n8n community node for Shareglint.
 *
 * Integration directories are the number one channel for this product. The
 * people there ALREADY have the problem and ALREADY have a budget for
 * automation — no need to educate them about the category.
 */
export class Shareglint implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Shareglint',
		name: 'shareglint',
		icon: { light: 'file:../../icons/shareglint.svg', dark: 'file:../../icons/shareglint.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Render Open Graph and social images from HTML templates with Shareglint',
		defaults: { name: 'Shareglint' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'shareglintApi', required: true }],

		properties: [
			// `image` is the default, so workflows saved before screenshots
			// existed (no `resource` parameter) keep their operation.
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				default: 'image',
				options: [
					{ name: 'Batch', value: 'batch' },
					{ name: 'Image', value: 'image' },
					{ name: 'Screenshot', value: 'screenshot' },
				],
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				default: 'generate',
				displayOptions: { show: { resource: ['image'] } },
				options: [
					{
						name: 'Create Signed URL',
						value: 'signedUrl',
						description:
							'Build a signed image URL for og:image — no render now; the first visit renders it',
						action: 'Create a signed image URL',
					},
					{
						name: 'Generate Image',
						value: 'generate',
						description: 'Render and wait for the result — usually about a second',
						action: 'Render an image from a template',
					},
					{
						name: 'Get Render',
						value: 'get',
						description: 'Check the status of a render requested earlier',
						action: 'Get a render',
					},
					{
						name: 'List Templates',
						value: 'templates',
						description: 'List the templates available on your account',
						action: 'List templates',
					},
					{
						name: 'Queue Image',
						value: 'queue',
						description: 'Return the render ID right away; the right mode for large batches',
						action: 'Queue an image render from a template',
					},
				],
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				default: 'take',
				displayOptions: { show: { resource: ['screenshot'] } },
				options: [
					{
						name: 'Take',
						value: 'take',
						description:
							'Screenshot a public web page and wait for the file — 1 render, full page 2',
						action: 'Take a screenshot of a web page',
					},
				],
			},

			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				default: 'create',
				displayOptions: { show: { resource: ['batch'] } },
				options: [
					{
						name: 'Create',
						value: 'create',
						description:
							'Render one image per row of a Google Sheet or CSV in the background — returns the queued batch',
						action: 'Create a batch',
					},
					{
						name: 'Get',
						value: 'get',
						description: 'Get the status, counts, ZIP URL and per-row images of a batch',
						action: 'Get a batch',
					},
				],
			},

			{
				displayName: 'Page URL',
				name: 'pageUrl',
				type: 'string',
				required: true,
				default: '',
				placeholder: 'https://example.com',
				description: 'A public http(s) address. Private and internal addresses are refused.',
				displayOptions: { show: { resource: ['screenshot'] } },
			},
			{
				displayName: 'Screenshot Options',
				name: 'screenshotOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: { show: { resource: ['screenshot'] } },
				options: [
					{
						displayName: 'Block Ads and Cookie Banners',
						name: 'blockAds',
						type: 'boolean',
						default: false,
						description: 'Whether to block common ad networks and hide the usual cookie-consent banners',
					},
					{
						displayName: 'Dark Mode',
						name: 'darkMode',
						type: 'boolean',
						default: false,
						description: 'Whether to emulate prefers-color-scheme: dark',
					},
					{
						displayName: 'Delay (Seconds)',
						name: 'delay',
						type: 'number',
						typeOptions: { minValue: 0, maxValue: 10 },
						default: 0,
						description: 'Extra wait after the page loads',
					},
					{
						displayName: 'Device',
						name: 'device',
						type: 'options',
						options: [
							{ name: 'Desktop (1440×900)', value: 'desktop' },
							{ name: 'Laptop (1280×800)', value: 'laptop' },
							{ name: 'Mobile (390×844)', value: 'mobile' },
							{ name: 'Tablet (820×1180)', value: 'tablet' },
						],
						default: 'laptop',
						description: 'Preset viewport; tablet and mobile also emulate a phone browser',
					},
					{
						displayName: 'Format',
						name: 'format',
						type: 'options',
						options: [
							{ name: 'JPEG', value: 'jpeg' },
							{ name: 'PDF', value: 'pdf' },
							{ name: 'PNG', value: 'png' },
							{ name: 'WebP', value: 'webp' },
						],
						default: 'png',
					},
					{
						displayName: 'Full Page',
						name: 'fullPage',
						type: 'boolean',
						default: false,
						description: 'Whether to capture the whole scrollable page (uses 2 renders instead of 1)',
					},
					{
						displayName: 'Hide Selectors',
						name: 'hide',
						type: 'string',
						default: '',
						placeholder: '.chat-widget, #promo',
						description: 'Comma-separated CSS selectors to hide',
					},
					{
						displayName: 'Idempotency Key',
						name: 'idempotencyKey',
						type: 'string',
						default: '',
						description: 'The same key with the same options returns the same screenshot without using quota again',
					},
					{
						displayName: 'Viewport Height',
						name: 'viewportHeight',
						type: 'number',
						typeOptions: { minValue: 200, maxValue: 2160 },
						default: 800,
					},
					{
						displayName: 'Viewport Width',
						name: 'viewportWidth',
						type: 'number',
						typeOptions: { minValue: 320, maxValue: 3840 },
						default: 1280,
					},
					{
						displayName: 'Wait for Selector',
						name: 'waitFor',
						type: 'string',
						default: '',
						description: 'A CSS selector that must appear before the screenshot',
					},
				],
			},

			{
				displayName: 'Template Name or ID',
				name: 'template',
				type: 'options',
				// Loaded from the user's account — no typing slugs from memory.
				typeOptions: { loadOptionsMethod: 'getTemplates' },
				default: '',
				required: true,
				description:
					'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
				displayOptions: { show: { operation: ['generate', 'queue', 'signedUrl', 'create'] } },
			},

			{
				displayName: 'Template Fields',
				name: 'modifications',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true },
				placeholder: 'Add Field',
				default: {},
				description:
					'Values for the template fields, e.g. title, author, site. In a signed URL a field named locale sets the template text language.',
				displayOptions: { show: { operation: ['generate', 'queue', 'signedUrl'] } },
				options: [
					{
						name: 'field',
						displayName: 'Field',
						values: [
							{
								displayName: 'Name',
								name: 'name',
								type: 'string',
								default: '',
								placeholder: 'title',
								description: 'The template field to fill, e.g. title, author or logo',
							},
							// n8n names an AI agent's argument after this label and sends the
							// agent no description: as "Value" (field0_Value) agents wrote an
							// image prompt here, and it was printed on the image.
							{
								displayName: 'Exact Text or URL to Show',
								name: 'value',
								type: 'string',
								default: '',
								description:
									'Printed on the image word for word. For an image field, such as logo, a public image URL.',
							},
						],
					},
				],
			},

			{
				displayName: 'File Type',
				name: 'extension',
				type: 'options',
				options: [
					{ name: 'JPEG (.jpg)', value: 'jpg' },
					{ name: 'PDF (.pdf)', value: 'pdf' },
					{ name: 'PNG (.png)', value: 'png' },
					{ name: 'WebP (.webp)', value: 'webp' },
				],
				default: 'png',
				description:
					'The extension picks the format and is part of the signature. Rasters are 2× the template size, JPEG and WebP at quality 85.',
				displayOptions: { show: { operation: ['signedUrl'] } },
			},

			{
				displayName: 'Render ID',
				name: 'renderId',
				type: 'string',
				default: '',
				required: true,
				placeholder: 'img_01m08s3ez1zcv28h335g9923bw',
				displayOptions: { show: { resource: ['image'], operation: ['get'] } },
			},

			// Batch → Create. Rows render in the background for minutes, so the
			// node returns the queued batch and never waits: the workflow goes on
			// from the batch.completed webhook or a later Batch → Get.
			{
				displayName: 'Rows From',
				name: 'source',
				type: 'options',
				noDataExpression: true,
				default: 'csvUrl',
				displayOptions: { show: { resource: ['batch'], operation: ['create'] } },
				options: [
					{
						name: 'CSV Text',
						value: 'csv',
						description: 'The text of a CSV file with a header row',
					},
					{
						name: 'Google Sheets or CSV Link',
						value: 'csvUrl',
						description: 'A sheet shared with "Anyone with the link", or a public CSV address',
					},
					{
						name: 'Rows (JSON)',
						value: 'rows',
						description: 'An array of objects: template field values plus optional ID and filename',
					},
				],
			},
			{
				displayName: 'Sheet or CSV URL',
				name: 'csvUrl',
				type: 'string',
				required: true,
				default: '',
				placeholder: 'https://docs.google.com/spreadsheets/d/…/edit#gid=0',
				description:
					'A Google Sheets link shared with "Anyone with the link" (an …/edit#gid=N link reads that tab), or a public CSV address. The first row holds the column names.',
				displayOptions: { show: { resource: ['batch'], operation: ['create'], source: ['csvUrl'] } },
			},
			{
				displayName: 'CSV Text',
				name: 'csv',
				type: 'string',
				typeOptions: { rows: 6 },
				required: true,
				default: '',
				placeholder: 'title,author\nTen things that ruin your sleep,Anna Kowalska',
				description: 'CSV with a header row; commas or semicolons',
				displayOptions: { show: { resource: ['batch'], operation: ['create'], source: ['csv'] } },
			},
			{
				displayName: 'Rows',
				name: 'rows',
				type: 'json',
				required: true,
				default: '[\n  { "id": "post-1", "filename": "ten-things", "title": "Ten things that ruin your sleep" }\n]',
				description:
					'One object per row with the template field values; the reserved keys ID (returned with the result) and filename (the file name in the ZIP) are optional',
				displayOptions: { show: { resource: ['batch'], operation: ['create'], source: ['rows'] } },
			},
			{
				displayName: 'Batch Options',
				name: 'batchOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: { show: { resource: ['batch'], operation: ['create'] } },
				options: [
					{
						displayName: 'Batch Name',
						name: 'name',
						type: 'string',
						default: '',
						description: 'A label shown in the Shareglint dashboard',
					},
					{
						displayName: 'Column Mapping',
						name: 'columns',
						type: 'fixedCollection',
						typeOptions: { multipleValues: true },
						placeholder: 'Add Mapping',
						default: {},
						description:
							'For a sheet or CSV: which column fills which template field. Without it columns are matched to fields by name (case and spaces ignored).',
						options: [
							{
								name: 'mapping',
								displayName: 'Mapping',
								values: [
									{
										displayName: 'Template Field',
										name: 'field',
										type: 'string',
										default: '',
										description: 'A template field, or ID or filename',
									},
									{
										displayName: 'Column',
										name: 'column',
										type: 'string',
										default: '',
										description: 'The column name in the header row',
									},
								],
							},
						],
					},
					{
						displayName: 'Format',
						name: 'format',
						type: 'options',
						options: [
							{ name: 'JPEG', value: 'jpeg' },
							{ name: 'PDF', value: 'pdf' },
							{ name: 'PNG', value: 'png' },
							{ name: 'WebP', value: 'webp' },
						],
						default: 'png',
					},
					{
						displayName: 'Idempotency Key',
						name: 'idempotencyKey',
						type: 'string',
						default: '',
						description:
							'The same key with the same options returns the same batch instead of creating a second one',
					},
					{
						displayName: 'Quality',
						name: 'quality',
						type: 'number',
						typeOptions: { minValue: 1, maxValue: 100 },
						default: 85,
						description: 'Compression quality for JPEG and WebP (1–100)',
					},
					{
						displayName: 'Scale',
						name: 'scale',
						type: 'options',
						options: [
							{ name: '1×', value: 1 },
							{ name: '2×', value: 2 },
						],
						default: 2,
						description: 'Pixel density for PNG, JPEG and WebP',
					},
					{
						displayName: 'Sizes',
						name: 'sizes',
						type: 'multiOptions',
						options: [
							{ name: 'A4 Paper, Landscape', value: 'a4' },
							{ name: 'OG (1200×630)', value: 'og' },
							{ name: 'Pinterest (1000×1500)', value: 'pinterest' },
							{ name: 'Portrait (1080×1350)', value: 'portrait' },
							{ name: 'Square (1080×1080)', value: 'square' },
							{ name: 'Story (1080×1920)', value: 'story' },
							{ name: 'US Letter Paper, Landscape', value: 'letter' },
							{ name: 'YouTube (1280×720)', value: 'youtube' },
						],
						default: [],
						description:
							"Render every row in each of these sizes — one image and one render of quota each. Default: the template's own size.",
					},
					{
						displayName: 'Template Text Language',
						name: 'locale',
						type: 'options',
						options: [
							{ name: 'English', value: 'en' },
							{ name: 'French', value: 'fr' },
							{ name: 'German', value: 'de' },
							{ name: 'Polish', value: 'pl' },
							{ name: 'Spanish', value: 'es' },
						],
						default: 'en',
						description:
							'Language for text the template adds itself, such as the date or reading time',
					},
					{
						displayName: 'Webhook URL',
						name: 'webhookUrl',
						type: 'string',
						default: '',
						description:
							'We POST one batch.completed event here when every row and the ZIP are done — for example the URL of an n8n Webhook node',
					},
				],
			},

			// Batch → Get.
			{
				displayName: 'Batch ID',
				name: 'batchId',
				type: 'string',
				default: '',
				required: true,
				placeholder: 'bat_01m5qkshpjmgv31xws7cvabrzd',
				displayOptions: { show: { resource: ['batch'], operation: ['get'] } },
			},
			{
				displayName: 'Items Options',
				name: 'itemsOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: { show: { resource: ['batch'], operation: ['get'] } },
				options: [
					{
						displayName: 'Items Cursor',
						name: 'after',
						type: 'string',
						default: '',
						description: 'The next_cursor of a previous Get, for the next page of items',
					},
					{
						displayName: 'Items per Page',
						name: 'limit',
						type: 'number',
						typeOptions: { minValue: 1, maxValue: 1000 },
						default: 50,
						description: 'Max number of results to return',
					},
				],
			},

			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: { show: { operation: ['generate', 'queue'] } },
				options: [
					{
						displayName: 'Format',
						name: 'format',
						type: 'options',
						options: [
							{ name: 'JPEG', value: 'jpeg' },
							{ name: 'PDF', value: 'pdf' },
							{ name: 'PNG', value: 'png' },
							{ name: 'WebP', value: 'webp' },
						],
						default: 'png',
						description:
							'File format. PDF is one page at the template size with vector text.',
					},
					{
						displayName: 'Idempotency Key',
						name: 'idempotencyKey',
						type: 'string',
						default: '',
						description:
							'The same key with the same body returns the same response — no second render and no second deduction from your quota',
					},
					{
						displayName: 'Quality',
						name: 'quality',
						type: 'number',
						typeOptions: { minValue: 1, maxValue: 100 },
						default: 85,
						description: 'Compression quality for JPEG and WebP (1–100). Ignored for PNG and PDF.',
					},
					{
						displayName: 'Scale',
						name: 'scale',
						type: 'options',
						options: [
							{ name: '1× (1200×630 for a 1200×630 Template)', value: 1 },
							{ name: '2× (2400×1260 for a 1200×630 Template)', value: 2 },
						],
						default: 2,
						description: 'Pixel density for PNG, JPEG and WebP. Ignored for PDF.',
					},
					{
						displayName: 'Size',
						name: 'size',
						type: 'options',
						options: [
							{ name: 'A4 Paper, Landscape', value: 'a4' },
							{ name: 'OG (1200×630)', value: 'og' },
							{ name: 'Pinterest (1000×1500)', value: 'pinterest' },
							{ name: 'Portrait (1080×1350)', value: 'portrait' },
							{ name: 'Square (1080×1080)', value: 'square' },
							{ name: 'Story (1080×1920)', value: 'story' },
							{ name: 'US Letter Paper, Landscape', value: 'letter' },
							{ name: 'YouTube (1280×720)', value: 'youtube' },
						],
						default: 'og',
						description:
							"Render in this size instead of the template's own. For a page to print, pick a paper size and the PDF format.",
					},
					{
						displayName: 'Template Text Language',
						name: 'locale',
						type: 'options',
						options: [
							{ name: 'English', value: 'en' },
							{ name: 'French', value: 'fr' },
							{ name: 'German', value: 'de' },
							{ name: 'Polish', value: 'pl' },
							{ name: 'Spanish', value: 'es' },
						],
						default: 'en',
						description:
							'Language for text the template adds itself, such as the date or reading time',
					},
					{
						displayName: 'Webhook URL',
						name: 'webhookUrl',
						type: 'string',
						default: '',
						description: 'We call this URL when the render finishes',
					},
				],
			},
		],
	};

	methods = {
		loadOptions: {
			async getTemplates(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const response = await this.helpers.httpRequestWithAuthentication.call(
					this,
					'shareglintApi',
					{
						method: 'GET',
						url: '/templates',
						baseURL: (await this.getCredentials('shareglintApi')).baseUrl as string,
						json: true,
					},
				);

				return (response.data ?? []).map((template: { name: string; slug: string }) => ({
					name: template.name,
					value: template.slug,
				}));
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const out: INodeExecutionData[] = [];
		const baseUrl = (await this.getCredentials('shareglintApi')).baseUrl as string;
		// Account id + signing secret for signed URLs, fetched once per run.
		let signing: { id: string; secret: string } | undefined;

		for (let i = 0; i < items.length; i++) {
			const operation = this.getNodeParameter('operation', i) as string;

			try {
				let request: IHttpRequestOptions;

				if (operation === 'signedUrl') {
					if (!signing) {
						const account = (await this.helpers.httpRequestWithAuthentication.call(
							this,
							'shareglintApi',
							{ method: 'GET', url: '/account', baseURL: baseUrl, json: true },
						)) as IDataObject;
						signing = { id: String(account.id), secret: String(account.signing_secret) };
					}

					const extension = this.getNodeParameter('extension', i) as string;
					const url = signedImageUrl(
						baseUrl.replace(/\/v1\/?$/, ''),
						signing.id,
						this.getNodeParameter('template', i) as string,
						readFields(this.getNodeParameter('modifications.field', i, []) as Field[]),
						signing.secret,
						extension,
					);

					out.push({ json: { url, extension }, pairedItem: { item: i } });
					continue;
				}

				const resource = this.getNodeParameter('resource', i, 'image') as string;

				if (resource === 'batch' && operation === 'create') {
					request = {
						method: 'POST',
						url: '/batches',
						...batchRequest(this, i),
					};
				} else if (resource === 'batch') {
					const o = this.getNodeParameter('itemsOptions', i, {}) as IDataObject;
					const batchId = String(this.getNodeParameter('batchId', i)).trim();
					request = {
						method: 'GET',
						url: `/batches/${encodeURIComponent(batchId)}`,
						qs: {
							...(o.limit !== undefined ? { limit: o.limit } : {}),
							...(o.after ? { after: o.after } : {}),
						},
					};
				} else if (resource === 'screenshot') {
					const o = this.getNodeParameter('screenshotOptions', i, {}) as IDataObject;
					const hide = String(o.hide ?? '')
						.split(',')
						.map((selector) => selector.trim())
						.filter(Boolean);

					request = {
						method: 'POST',
						url: '/screenshots?wait=true',
						body: {
							url: this.getNodeParameter('pageUrl', i),
							// Only options the user added — the API applies its own defaults.
							...(o.format ? { format: o.format } : {}),
							...(o.device ? { device: o.device } : {}),
							...(o.viewportWidth !== undefined ? { viewport_width: o.viewportWidth } : {}),
							...(o.viewportHeight !== undefined ? { viewport_height: o.viewportHeight } : {}),
							...(o.fullPage !== undefined ? { full_page: o.fullPage } : {}),
							...(o.darkMode !== undefined ? { dark_mode: o.darkMode } : {}),
							...(o.blockAds !== undefined ? { block_ads: o.blockAds } : {}),
							...(o.delay ? { delay: o.delay } : {}),
							...(o.waitFor ? { wait_for: o.waitFor } : {}),
							...(hide.length ? { hide } : {}),
						},
						...(o.idempotencyKey ? { headers: { 'Idempotency-Key': o.idempotencyKey } } : {}),
					};
				} else if (operation === 'templates') {
					request = { method: 'GET', url: '/templates' };
				} else if (operation === 'get') {
					const renderId = this.getNodeParameter('renderId', i) as string;
					request = { method: 'GET', url: `/images/${encodeURIComponent(renderId)}` };
				} else {
					const options = this.getNodeParameter('options', i, {}) as IDataObject;
					const modifications = readFields(
						this.getNodeParameter('modifications.field', i, []) as Field[],
					);

					request = {
						method: 'POST',
						// ?wait=true holds the connection until the image is ready; in
						// queue mode we return immediately with just the ID.
						url: operation === 'generate' ? '/images?wait=true' : '/images',
						body: {
							template: this.getNodeParameter('template', i),
							modifications,
							...(options.locale ? { locale: options.locale } : {}),
							...(options.webhookUrl ? { webhook_url: options.webhookUrl } : {}),
							// Only options the user added — the API applies its own defaults.
							...(options.format ? { format: options.format } : {}),
							...(options.size ? { size: options.size } : {}),
							...(options.quality !== undefined ? { quality: options.quality } : {}),
							...(options.scale !== undefined ? { scale: options.scale } : {}),
						},
						...(options.idempotencyKey
							? { headers: { 'Idempotency-Key': options.idempotencyKey } }
							: {}),
					};
				}

				const response = (await this.helpers.httpRequestWithAuthentication.call(
					this,
					'shareglintApi',
					{ ...request, baseURL: baseUrl, json: true },
				)) as IDataObject;

				out.push({ json: response, pairedItem: { item: i } });
			} catch (error) {
				// With "continue on fail" n8n expects the error in the output data
				// instead of the whole workflow failing.
				if (this.continueOnFail()) {
					// n8n's message is generic ("Your request is invalid…"); the reason
					// our API gives is in the description.
					const { message, description } = error as Error & { description?: string | null };
					const reason =
						description && !message.includes(description) ? `${message}: ${description}` : message;
					out.push({ json: { error: reason }, pairedItem: { item: i } });
					continue;
				}

				throw new NodeApiError(this.getNode(), error as JsonObject, { itemIndex: i });
			}
		}

		return [out];
	}
}

type Field = { name: string; value: string };

/**
 * Body and headers of POST /v1/batches. Exactly one source of rows is sent,
 * and unset options are left out: the API refuses empty or null source keys.
 */
function batchRequest(
	ctx: IExecuteFunctions,
	i: number,
): Pick<IHttpRequestOptions, 'body' | 'headers'> {
	const source = ctx.getNodeParameter('source', i) as string;
	const o = ctx.getNodeParameter('batchOptions', i, {}) as IDataObject;
	const body: IDataObject = { template: ctx.getNodeParameter('template', i) };

	if (source === 'rows') {
		const raw = ctx.getNodeParameter('rows', i);
		let rows: unknown = raw;
		if (typeof raw === 'string') {
			try {
				rows = JSON.parse(raw);
			} catch {
				throw new NodeOperationError(ctx.getNode(), 'Rows must be valid JSON', { itemIndex: i });
			}
		}
		if (!Array.isArray(rows) || !rows.every((row) => row && typeof row === 'object' && !Array.isArray(row))) {
			throw new NodeOperationError(ctx.getNode(), 'Rows must be a JSON array of objects', {
				itemIndex: i,
				description: 'For example [{ "id": "post-1", "title": "Hello" }]',
			});
		}
		body.rows = rows as IDataObject[];
	} else {
		if (source === 'csv') {
			body.csv = ctx.getNodeParameter('csv', i) as string;
		} else {
			body.csv_url = String(ctx.getNodeParameter('csvUrl', i)).trim();
		}
		const mapping = ((o.columns as IDataObject | undefined)?.mapping ?? []) as Array<{
			field: string;
			column: string;
		}>;
		const columns: Record<string, string> = {};
		for (const { field, column } of mapping) {
			if (field?.trim() && column?.trim()) columns[field.trim()] = column.trim();
		}
		if (Object.keys(columns).length) body.columns = columns;
	}

	const sizes = (o.sizes as string[] | undefined) ?? [];
	if (sizes.length) body.sizes = sizes;
	if (o.format) body.format = o.format;
	if (o.quality !== undefined) body.quality = o.quality;
	if (o.scale !== undefined) body.scale = o.scale;
	if (o.locale) body.locale = o.locale;
	if (o.name) body.name = o.name;
	if (o.webhookUrl) body.webhook_url = o.webhookUrl;

	return {
		body,
		...(o.idempotencyKey ? { headers: { 'Idempotency-Key': o.idempotencyKey as string } } : {}),
	};
}

function readFields(collection: Field[]): Record<string, string> {
	const fields: Record<string, string> = {};
	for (const { name, value } of collection) {
		if (name) fields[name] = value;
	}
	return fields;
}

/** RFC 3986 encoding, as PHP's rawurlencode: encodeURIComponent leaves !'()* alone. */
function rfc3986(value: string): string {
	return encodeURIComponent(value).replace(
		/[!'()*]/g,
		(c) => '%' + c.charCodeAt(0).toString(16).toUpperCase(),
	);
}

/**
 * GET /i/{account}/{template}.{ext}?fields&s=SIGNATURE — the same canonical
 * string as the API docs: path + '?' + every parameter sorted by name, name and
 * value RFC 3986-encoded, joined with '&'; s = first 32 hex chars of HMAC-SHA256.
 */
function signedImageUrl(
	origin: string,
	account: string,
	template: string,
	params: Record<string, string>,
	secret: string,
	extension: string,
): string {
	const path = `/i/${account}/${template}.${extension}`;
	const query = Object.keys(params)
		.sort()
		.map((name) => `${rfc3986(name)}=${rfc3986(String(params[name]))}`)
		.join('&');
	const s = createHmac('sha256', secret).update(`${path}?${query}`).digest('hex').slice(0, 32);

	return `${origin}${path}?${query ? query + '&' : ''}s=${s}`;
}
