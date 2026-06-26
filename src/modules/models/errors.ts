import { SamaMentorError } from "../../core/errors";

export class ModelProviderError extends SamaMentorError {
  public constructor(message: string, cause?: unknown) {
    super(message, { code: "MODEL_PROVIDER_ERROR", cause });
  }
}

export class MissingModelApiKeyError extends ModelProviderError {
  public constructor(providerName: string) {
    super(`${providerName} API key is required before making model calls.`);
    this.name = new.target.name;
  }
}

export class UnsupportedModelCapabilityError extends ModelProviderError {
  public constructor(providerName: string, capability: string) {
    super(`${providerName} provider does not support ${capability}.`);
    this.name = new.target.name;
  }
}

export class ModelRateLimitError extends ModelProviderError {
  public constructor(message = "Model provider rate limit exceeded.", cause?: unknown) {
    super(message, cause);
    this.name = new.target.name;
  }
}

export class ModelTimeoutError extends ModelProviderError {
  public constructor(message = "Model provider request timed out.", cause?: unknown) {
    super(message, cause);
    this.name = new.target.name;
  }
}

export class StructuredOutputParseError extends ModelProviderError {
  public readonly rawText: string;

  public readonly rawTextPreview: string;

  public readonly provider?: string;

  public readonly model?: string;

  public readonly component?: string;

  public readonly parseError?: string;

  public constructor(
    rawText: string,
    cause?: unknown,
    details: {
      provider?: string;
      model?: string;
      component?: string;
      parseError?: string;
    } = {}
  ) {
    super("Model returned structured output that could not be parsed as JSON.", cause);
    this.name = new.target.name;
    this.rawText = rawText;
    this.rawTextPreview = rawText.replace(/\s+/gu, " ").trim().slice(0, 500);
    this.provider = details.provider;
    this.model = details.model;
    this.component = details.component;
    this.parseError = details.parseError;
  }
}

export class EmptyModelResponseError extends ModelProviderError {
  public constructor(message = "Model provider returned an empty response.") {
    super(message);
    this.name = new.target.name;
  }
}
