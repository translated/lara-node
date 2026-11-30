import { LaraApiError, TimeoutError } from "./errors";
import type { LaraClient } from "./net/lara";
import type { MultiPartFile } from "./net/lara/client";
import createS3Client from "./net/s3";
import type { BrowserS3Client } from "./net/s3/browser-client";
import type { S3UploadFields } from "./net/s3/client";
import type { LaraStream } from "./net/s3/laraStream";
import type { NodeS3Client } from "./net/s3/node-client";
import type {
    IntelligenceFailure,
    NGGlossaryMatch,
    NGMemoryMatch,
    StyleguideResults,
    TextBlock,
    TranslationStyle
} from "./translator";
import toSnakeCase from "./utils/to-snake-case";

type UploadUrlData = {
    url: string;
    fields: S3UploadFields;
};

// biome-ignore format: keep comments aligned
export enum DocumentStatus {
    INITIALIZED = "initialized",    // just been created
    ANALYZING = "analyzing",        // being analyzed for language detection and chars count
    PAUSED = "paused",              // paused after analysis, needs user confirm
    READY = "ready",                // ready to be translated
    TRANSLATING = "translating",
    TRANSLATED = "translated",
    ERROR = "error"
}

export interface DocxExtractionParams {
    extractComments?: boolean;
    acceptRevisions?: boolean;
}

export type DocumentOptions = {
    adaptTo?: string[];
    glossaries?: string[];
    noTrace?: boolean;
    style?: TranslationStyle;
    styleguideId?: string;
    styleguideExplanationLanguage?: string;
};

export type DocumentDownloadOptions = {
    outputFormat?: string;
};

export type DocumentUploadOptions = DocumentOptions & {
    password?: string;
    extractionParams?: DocxExtractionParams;

    // Optional length of the file in bytes, needed for some upload scenarios
    contentLength?: number;
};

export interface Document {
    readonly id: string;
    readonly status: DocumentStatus;
    readonly source?: string;
    readonly target: string;
    readonly filename: string;
    readonly createdAt: Date;
    readonly updatedAt: Date;
    readonly options?: DocumentOptions;
    readonly translatedChars?: number;
    readonly totalChars?: number;
    readonly errorReason?: string;
}

export type DocumentTranslateOptions = DocumentUploadOptions & DocumentDownloadOptions;

export type DocumentStyleguideReportOptions = {
    verbose?: boolean;
};

export interface DocumentStyleguideSegment {
    readonly contentType: string;
    readonly sourceLanguage: string;
    readonly translation: TextBlock[];
    readonly adaptedTo?: string[];
    readonly glossaries?: string[];
    readonly adaptedToMatches?: NGMemoryMatch[][];
    readonly glossariesMatches?: NGGlossaryMatch[][];
    readonly styleguideResults?: StyleguideResults<TextBlock[]>;
    readonly warnings?: { prosa?: IntelligenceFailure };
}

function defaultTranslatable(block: { translatable?: boolean }): void {
    // Default an omitted translatable flag to true in report blocks to match the other SDKs.
    block.translatable ??= true;
}

export class Documents {
    private readonly client: LaraClient;
    private readonly s3Client: BrowserS3Client | NodeS3Client;

    constructor(client: LaraClient) {
        this.client = client;
        this.s3Client = createS3Client();
    }

    public async upload(
        file: MultiPartFile,
        filename: string,
        source: string | null,
        target: string,
        options?: DocumentUploadOptions
    ): Promise<Document> {
        const { url, fields } = await this.client.get<UploadUrlData>(`/v2/documents/upload-url`, { filename });

        await this.s3Client.upload(url, fields, file, options?.contentLength);

        const headers: Record<string, string> = options?.noTrace ? { "X-No-Trace": "true" } : {};

        return this.client.post<Document>(
            "/v2/documents",
            {
                source,
                target,
                s3key: fields.key,
                adapt_to: options?.adaptTo,
                glossaries: options?.glossaries,
                style: options?.style,
                styleguide_id: options?.styleguideId,
                styleguide_explanation_language: options?.styleguideExplanationLanguage,
                password: options?.password,
                extraction_params: options?.extractionParams ? toSnakeCase(options.extractionParams) : undefined
            },
            undefined,
            headers
        );
    }

    public async status(id: string): Promise<Document> {
        return await this.client.get<Document>(`/v2/documents/${id}`);
    }

    public async getStyleguideReport(
        id: string,
        options?: DocumentStyleguideReportOptions
    ): Promise<Record<number, DocumentStyleguideSegment>> {
        const report = await this.client.get<Record<number, DocumentStyleguideSegment>>(
            `/v2/documents/${id}/styleguide-report`,
            { verbose: options?.verbose }
        );
        for (const segment of Object.values(report)) {
            segment.translation.forEach(defaultTranslatable);
            segment.styleguideResults?.originalTranslation.forEach(defaultTranslatable);
        }
        return report;
    }

    public async download(id: string, options?: DocumentDownloadOptions): Promise<Blob | Buffer> {
        const { url } = await this.client.get<{ url: string }>(`/v2/documents/${id}/download-url`, {
            output_format: options?.outputFormat
        });

        return await this.s3Client.download(url);
    }

    public async downloadStream(id: string, options?: DocumentDownloadOptions): Promise<LaraStream> {
        const { url } = await this.client.get<{ url: string }>(`/v2/documents/${id}/download-url`, {
            output_format: options?.outputFormat
        });

        return (await this.s3Client.downloadStream(url)) as LaraStream;
    }

    public async translate(
        file: MultiPartFile,
        filename: string,
        source: string | null,
        target: string,
        options?: DocumentTranslateOptions
    ): Promise<Blob | Buffer> {
        const uploadOptions: DocumentUploadOptions = {
            adaptTo: options?.adaptTo,
            glossaries: options?.glossaries,
            noTrace: options?.noTrace,
            style: options?.style,
            styleguideId: options?.styleguideId,
            styleguideExplanationLanguage: options?.styleguideExplanationLanguage,
            password: options?.password,
            extractionParams: options?.extractionParams,
            contentLength: options?.contentLength
        };

        const { id } = await this.upload(file, filename, source, target, uploadOptions);

        const downloadOptions = options?.outputFormat ? { outputFormat: options.outputFormat } : undefined;

        const pollingInterval = 2000;
        const maxWaitTime = 1000 * 60 * 15; // 15 minutes
        const start = Date.now();

        while (Date.now() - start < maxWaitTime) {
            await new Promise((resolve) => setTimeout(resolve, pollingInterval));

            const { status, errorReason } = await this.status(id);

            if (status === DocumentStatus.TRANSLATED) return await this.download(id, downloadOptions);
            if (status === DocumentStatus.ERROR) {
                throw new LaraApiError(500, "DocumentError", errorReason as string);
            }
        }

        throw new TimeoutError();
    }

    public async translateStream(
        file: MultiPartFile,
        filename: string,
        source: string | null,
        target: string,
        options?: DocumentTranslateOptions
    ): Promise<LaraStream> {
        const uploadOptions: DocumentUploadOptions = {
            adaptTo: options?.adaptTo,
            glossaries: options?.glossaries,
            noTrace: options?.noTrace,
            style: options?.style,
            styleguideId: options?.styleguideId,
            styleguideExplanationLanguage: options?.styleguideExplanationLanguage,
            password: options?.password,
            extractionParams: options?.extractionParams,
            contentLength: options?.contentLength
        };

        const { id } = await this.upload(file, filename, source, target, uploadOptions);

        const downloadOptions = options?.outputFormat ? { outputFormat: options.outputFormat } : undefined;

        const pollingInterval = 2000;
        const maxWaitTime = 1000 * 60 * 15; // 15 minutes
        const start = Date.now();

        while (Date.now() - start < maxWaitTime) {
            await new Promise((resolve) => setTimeout(resolve, pollingInterval));

            const { status, errorReason } = await this.status(id);

            if (status === DocumentStatus.TRANSLATED) return await this.downloadStream(id, downloadOptions);
            if (status === DocumentStatus.ERROR) {
                throw new LaraApiError(500, "DocumentError", errorReason as string);
            }
        }

        throw new TimeoutError();
    }
}
