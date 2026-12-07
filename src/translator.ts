import { AudioTranslator } from "./audioTranslator";
import type { AccessKey, AuthToken } from "./credentials";
import { Documents } from "./documents";
import { Glossaries } from "./glossaries";
import { ImageTranslator } from "./imageTranslator";
import { Memories } from "./memories";
import createClient, { HttpClient, type LaraClient } from "./net/lara";
import { Styleguides } from "./styleguides";
import { DEFAULT_BASE_URL } from "./utils/defaultBaseUrl";
import { version } from "./utils/sdk-version";

export type TranslatorOptions = {
    serverUrl?: string;
    connectionTimeoutMs?: number;
    keepAlive?: boolean;
    sessionId?: string;
};

export interface NGMemoryMatch {
    memory: string;
    tuid?: string;
    language: [string, string];
    sentence: string;
    translation: string;
    score: number;
}

export interface NGGlossaryMatch {
    glossary: string;
    language: [string, string];
    term: string;
    translation: string;
}

export interface ProfanityDetectResult {
    maskedText: string;
    profanities: {
        text: string;
        startCharIndex: number;
        endCharIndex: number;
        score: number;
    }[];
    error?: string;
}

export interface ProfanitiesResult {
    target: ProfanityDetectResult | ProfanityDetectResult[];
    source?: ProfanityDetectResult | ProfanityDetectResult[];
}

export interface TextBlock {
    readonly text: string;
    readonly translatable?: boolean;
}

export type StyleguideChange = {
    id?: string;
    originalTranslation: string;
    refinedTranslation: string;
    explanation: string;
};

export type StyleguideResults<T extends string | string[] | TextBlock[]> = {
    originalTranslation: T;
    changes: StyleguideChange[];
};

export type ImageContext = {
    /** HTTPS URL or base64 data URL containing a PNG, JPEG or WebP image. */
    url: string;
};

export type IntelligenceFailure = {
    applied: false;
    error: { statusCode: number; message: string };
};

export type ReferenceRetrievalFailure = {
    applied: false | "partial";
    error: IntelligenceFailure["error"];
};

export type ReasoningWarning = {
    code: "image_context_unavailable";
    message: string;
};

export type ReasoningFeedback = (IntelligenceFailure | { applied: true }) & {
    warnings?: ReasoningWarning[];
};

export interface TextResult<T extends string | string[] | TextBlock[]> {
    readonly contentType: string;
    readonly sourceLanguage: string;
    readonly translation: T;
    readonly adaptedTo?: string[];
    readonly glossaries?: string[];
    readonly adaptedToMatches?: NGMemoryMatch[] | NGMemoryMatch[][];
    readonly glossariesMatches?: NGGlossaryMatch[] | NGGlossaryMatch[][];
    readonly profanities?: ProfanitiesResult;
    readonly styleguideResults?: StyleguideResults<T>;
    readonly warnings?: {
        /** Reasoning failed or completed without the requested image context. */
        reasoning?: ReasoningFeedback;
        references?: ReferenceRetrievalFailure;
        prosa?: IntelligenceFailure;
    };
}

export type ReasoningEffort = "low" | "medium" | "high";

export type TranslateOptions = {
    sourceHint?: string;
    /**
     * If true, require support for exact source and target language variants (e.g. en-AU);
     * otherwise, base language support (e.g. en) is sufficient.
     */
    strictLanguages?: boolean;
    adaptTo?: string[];
    instructions?: string[];
    glossaries?: string[];
    contentType?: string;
    /** @deprecated This parameter is deprecated. */
    multiline?: boolean;
    timeoutInMillis?: number;
    priority?: "normal" | "background";
    useCache?: boolean | "overwrite";
    cacheTTLSeconds?: number;
    noTrace?: boolean;
    verbose?: boolean;
    headers?: Record<string, string>;
    style?: TranslationStyle;
    reasoning?: boolean;
    /** Requires reasoning: true. Omit to use the server default. */
    reasoningEffort?: ReasoningEffort;
    /**
     * Visual context for text translation: one image, supplied as an object or array.
     * Requires reasoning: true when non-empty. Inline images are limited
     * to 5 MiB of decoded data. Omit or pass [] for text-only translation.
     */
    imageContext?: ImageContext | ImageContext[];
    metadata?: string | Record<string, unknown>;
    profanitiesDetect?: ProfanitiesDetect;
    profanitiesHandling?: ProfanitiesHandling;
    styleguideId?: string;
    styleguideReasoning?: boolean;
    styleguideExplanationLanguage?: string;
};

export type TranslationStyle = "faithful" | "fluid" | "creative";

export type ProfanitiesDetect = "target" | "source_target";
export type ProfanitiesHandling = "hide" | "avoid" | "detect";
export interface QualityEstimationResult {
    score: number;
}
export interface DetectResult {
    language: string;
    contentType: string;
    predictions: {
        language: string;
        confidence: number;
    }[];
}

/** One to four translations keyed by the caller's exact model names. */
type EvaluateTranslations = Record<string, { translation: string }>;

export type EvaluateSource = {
    source: string;
    sourceLanguage: string;
    targetLanguage: string;
    /** Omit to select all accessible memories, or pass [] to disable memory matches. */
    adaptTo?: string[];
    glossaries?: string[];
    styleguideId?: string;
    /** Localization context, explicit requirements, or customer hints for this source. */
    contextDescription?: string[];
} & (
    | { translations: EvaluateTranslations; models?: never }
    | {
          /** @deprecated Use `translations` instead. */
          models: EvaluateTranslations;
          translations?: never;
      }
);

export interface EvaluateOptions {
    /** Reasoning effort for the entire request. The API defaults to high. */
    reasoningEffort?: ReasoningEffort;
}

export type EvaluateVerdict = "PASS" | "FAIL" | "UNKNOWN";

type EvaluateAssessment =
    | { status: "fail" }
    | {
          status: "completed";
          translations: Record<string, { translation: string; verdict: EvaluateVerdict }>;
          explanation: string;
      };

export type EvaluateResult = Pick<EvaluateSource, "source" | "sourceLanguage" | "targetLanguage"> & {
    id: string;
} & EvaluateAssessment;

export interface EvaluateSummary {
    /** Winning candidate name, or null when a multi-candidate batch has no winner. */
    winner?: string | null;
    /** Z-score for the lead over the runner-up. */
    winnerConfidence?: number | null;
    totalSources: number;
    completedSources: number;
    /** Verdict rates range from 0 to 1 and are null when no sources complete. */
    translations: Record<
        string,
        {
            passRate: number | null;
            failRate: number | null;
            unknownRate: number | null;
            marginOfError: number | null;
            confidenceInterval: { lower: number; upper: number } | null;
        }
    >;
}

export interface EvaluateSingleResponse {
    results: EvaluateResult[];
    summary?: never;
}

export interface EvaluateBatchResponse {
    results: EvaluateResult[];
    summary: EvaluateSummary;
}

export type EvaluateResponse = EvaluateSingleResponse | EvaluateBatchResponse;

interface EvaluateWireResponse {
    results: ({ id: string; source: string; source_language: string; target_language: string } & EvaluateAssessment)[];
    summary?: {
        winner?: string | null;
        winner_confidence?: number | null;
        total_sources: number;
        completed_sources: number;
        translations: Record<
            string,
            {
                pass_rate: number | null;
                fail_rate: number | null;
                unknown_rate: number | null;
                margin_of_error?: number | null;
                confidence_interval?: { lower: number; upper: number } | null;
            }
        >;
    };
}

export class Translator {
    protected readonly client: LaraClient;
    public readonly memories: Memories;
    public readonly documents: Documents;
    public readonly glossaries: Glossaries;
    public readonly styleguides: Styleguides;
    public readonly audio: AudioTranslator;
    public readonly images: ImageTranslator;

    constructor(auth: AccessKey | AuthToken, options?: TranslatorOptions) {
        this.client = createClient(
            auth,
            options?.serverUrl,
            options?.keepAlive,
            options?.connectionTimeoutMs,
            options?.sessionId
        );
        this.memories = new Memories(this.client);
        this.documents = new Documents(this.client);
        this.glossaries = new Glossaries(this.client);
        this.styleguides = new Styleguides(this.client);
        this.audio = new AudioTranslator(this.client);
        this.images = new ImageTranslator(this.client);
    }

    get version(): string {
        return version;
    }

    async getLanguages(): Promise<string[]> {
        return await this.client.get<string[]>("/v2/languages");
    }

    /** Evaluate named translations. An array of sources also returns a benchmark summary. */
    evaluate(source: EvaluateSource, options?: EvaluateOptions): Promise<EvaluateSingleResponse>;
    evaluate(sources: EvaluateSource[], options?: EvaluateOptions): Promise<EvaluateBatchResponse>;
    evaluate(input: EvaluateSource | EvaluateSource[], options?: EvaluateOptions): Promise<EvaluateResponse>;
    async evaluate(input: EvaluateSource | EvaluateSource[], options?: EvaluateOptions): Promise<EvaluateResponse> {
        function serializeSource({
            sourceLanguage,
            targetLanguage,
            adaptTo,
            styleguideId,
            contextDescription,
            source,
            translations,
            models,
            glossaries
        }: EvaluateSource) {
            const candidates = translations ?? models;
            if (!candidates || (translations !== undefined && models !== undefined)) {
                throw new TypeError("Provide exactly one of translations or models per source.");
            }
            return {
                source,
                translations: Object.fromEntries(
                    Object.entries(candidates).map(([name, { translation }]) => [name, { translation }])
                ),
                glossaries: glossaries ?? undefined,
                source_language: sourceLanguage,
                target_language: targetLanguage,
                adapt_to: adaptTo ?? undefined,
                styleguide_id: styleguideId ?? undefined,
                context_description: contextDescription ?? undefined
            };
        }

        const body = Array.isArray(input) ? input.map(serializeSource) : serializeSource(input);
        const response = await this.client.postRaw<EvaluateWireResponse>("/v2/evaluate", body, {
            reasoning_effort: options?.reasoningEffort
        });
        const results = response.results.map(({ id, source, source_language, target_language, ...assessment }) => {
            const metadata = { id, source, sourceLanguage: source_language, targetLanguage: target_language };
            if (assessment.status === "fail") return { ...metadata, status: assessment.status };
            return {
                ...metadata,
                status: assessment.status,
                translations: assessment.translations,
                explanation: assessment.explanation
            };
        });
        const { summary } = response;
        if (!summary) return { results };
        return {
            results,
            summary: {
                ...(summary.winner !== undefined && { winner: summary.winner }),
                ...(summary.winner_confidence !== undefined && { winnerConfidence: summary.winner_confidence }),
                totalSources: summary.total_sources,
                completedSources: summary.completed_sources,
                translations: Object.fromEntries(
                    Object.entries(summary.translations).map(([name, rates]) => [
                        name,
                        {
                            passRate: rates.pass_rate,
                            failRate: rates.fail_rate,
                            unknownRate: rates.unknown_rate,
                            marginOfError: rates.margin_of_error ?? null,
                            confidenceInterval: rates.confidence_interval ?? null
                        }
                    ])
                )
            }
        };
    }

    async translate<T extends string | string[] | TextBlock[]>(
        text: T,
        source: string | null,
        target: string,
        options?: TranslateOptions,
        callback?: (partialResult: TextResult<T>) => void
    ): Promise<TextResult<T>> {
        const headers: Record<string, string> = {};

        if (options?.headers) {
            for (const [name, value] of Object.entries(options.headers)) {
                headers[name] = value;
            }
        }

        if (options?.noTrace) {
            headers["X-No-Trace"] = "true";
        }

        const response = this.client.postAndGetStream<TextResult<T>>(
            "/v2/translate",
            {
                q: text,
                source,
                target,
                source_hint: options?.sourceHint,
                strict_languages: options?.strictLanguages,
                content_type: options?.contentType,
                multiline: options?.multiline,
                adapt_to: options?.adaptTo,
                glossaries: options?.glossaries,
                instructions: options?.instructions,
                timeout: options?.timeoutInMillis,
                priority: options?.priority,
                use_cache: options?.useCache,
                cache_ttl: options?.cacheTTLSeconds,
                verbose: options?.verbose,
                style: options?.style,
                reasoning: options?.reasoning,
                effort: options?.reasoningEffort,
                image_context: options?.imageContext,
                metadata: options?.metadata,
                profanities_detect: options?.profanitiesDetect,
                profanities_handling: options?.profanitiesHandling,
                styleguide_id: options?.styleguideId,
                styleguide_reasoning: options?.styleguideReasoning,
                styleguide_explanation_language: options?.styleguideExplanationLanguage
            },
            undefined,
            headers
        );

        let lastResult: TextResult<T> | undefined;
        for await (const partial of response) {
            if (options?.reasoning && callback) callback(partial);
            lastResult = partial;
        }

        if (!lastResult) throw new Error("No translation result received.");

        return lastResult;
    }

    async detect(text: string | string[], hint?: string, passlist?: string[]): Promise<DetectResult> {
        return await this.client.post<DetectResult>("/v2/detect/language", {
            q: text,
            hint,
            passlist
        });
    }

    async detectProfanities(text: string, language: string, contentType: string): Promise<ProfanityDetectResult> {
        return await this.client.post<ProfanityDetectResult>("/v2/detect/profanities", {
            text,
            language,
            content_type: contentType
        });
    }

    async qualityEstimation(
        source: string,
        target: string,
        sentence: string | string[],
        translation: string | string[]
    ): Promise<QualityEstimationResult | QualityEstimationResult[]> {
        return await this.client.post<QualityEstimationResult | QualityEstimationResult[]>(
            "/v2/detect/quality-estimation",
            {
                source,
                target,
                sentence,
                translation
            }
        );
    }

    static async getLoginUrl(serverUrl?: string): Promise<string> {
        if (!serverUrl) serverUrl = DEFAULT_BASE_URL;
        const { body } = await HttpClient.get(`${serverUrl.replace(/\/+$/, "")}/v2/auth/login-page`);
        return body;
    }
}
