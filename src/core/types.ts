export const SERVICE_NAME = "sama-mentor" as const;

export type ServiceName = typeof SERVICE_NAME;

export type RuntimeEnvironment = "development" | "test" | "production";

export interface HealthResponse {
  status: "ok";
  service: ServiceName;
}

export type ExternalService = "anthropic" | "database" | "deepseek" | "gemini" | "openai";
