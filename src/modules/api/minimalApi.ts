import type { IncomingMessage, ServerResponse } from "node:http";

import { SamaMentorError } from "../../core/errors";
import { getDatabasePool } from "../../db/client";
import {
  createMemory,
  getPersonaFileBySlug,
  listCommitments,
  listDecisions,
  listOpenCommitments,
  listPersonaFiles,
  listSources,
  markMemoryOutdated,
  updateMemory,
  type CreateMemoryInput,
  type Memory,
  type UpdateMemoryInput
} from "../../db";
import type { Commitment, Decision, PersonaFile, Queryable, Source } from "../../db";
import { MemoryService, isMemoryType } from "../memory";
import { createDefaultProactiveEngine, type ProactiveEventType } from "../proactive";
import { ProactiveValidationError, isProactiveEventType } from "../proactive";
import {
  createDefaultSchedulerService,
  SchedulerValidationError,
  SCHEDULER_JOB_TYPES,
  type SchedulerAllDueResult,
  type SchedulerJobResult,
  type SchedulerJobType
} from "../scheduler";

export interface MinimalApiOptions {
  db?: Queryable;
  proactiveService?: {
    generateProactiveMessage(input: {
      event_type: ProactiveEventType;
      conversation_id?: string;
      dryRun?: boolean;
      debug?: boolean;
    }): Promise<unknown>;
  };
  schedulerService?: {
    runJob(input: { job: SchedulerJobType; dryRun?: boolean; debug?: boolean }): Promise<SchedulerJobResult>;
    runAllDue(input?: { dryRun?: boolean; debug?: boolean }): Promise<SchedulerAllDueResult>;
  };
  memoryService?: Pick<MemoryService, "createMemory" | "updateMemory" | "listActiveMemory" | "listActiveMemoryByType" | "markMemoryOutdated">;
  repositories?: Partial<{
    listOpenCommitments(db: Queryable): Promise<Commitment[]>;
    listCommitments(db: Queryable): Promise<Commitment[]>;
    listDecisions(db: Queryable): Promise<Decision[]>;
    listSources(db: Queryable): Promise<Source[]>;
    listPersonaFiles(db: Queryable): Promise<PersonaFile[]>;
    getPersonaFileBySlug(db: Queryable, slug: string): Promise<PersonaFile | null>;
  }>;
}

interface ProactiveRequestBody {
  type?: unknown;
  conversation_id?: unknown;
  dryRun?: unknown;
  debug?: unknown;
}

interface SchedulerRequestBody {
  job?: unknown;
  dryRun?: unknown;
  debug?: unknown;
}

export async function handleMinimalApiRequest(
  request: IncomingMessage,
  response: ServerResponse,
  options: MinimalApiOptions = {}
): Promise<boolean> {
  const url = new URL(request.url ?? "/", "http://localhost");
  const pathname = url.pathname;

  try {
    if (request.method === "POST" && pathname === "/api/proactive") {
      await handleProactive(request, response, options);
      return true;
    }

    if (request.method === "POST" && pathname === "/api/scheduler/run") {
      await handleSchedulerRun(request, response, options);
      return true;
    }

    if (pathname === "/api/memory") {
      await handleMemoryCollection(request, response, options, url);
      return true;
    }

    const memoryMatch = pathname.match(/^\/api\/memory\/([^/]+)(?:\/(outdated))?$/u);

    if (memoryMatch) {
      await handleMemoryItem(request, response, options, memoryMatch[1] ?? "", memoryMatch[2]);
      return true;
    }

    if (request.method === "GET" && pathname === "/api/commitments") {
      const db = getDb(options);
      const repository = options.repositories ?? {};
      const commitments = url.searchParams.get("status") === "open"
        ? await (repository.listOpenCommitments ?? listOpenCommitments)(db)
        : await (repository.listCommitments ?? listCommitments)(db);
      sendJson(response, 200, { commitments });
      return true;
    }

    if (request.method === "GET" && pathname === "/api/decisions") {
      const decisions = await (options.repositories?.listDecisions ?? listDecisions)(getDb(options));
      sendJson(response, 200, { decisions });
      return true;
    }

    if (request.method === "GET" && pathname === "/api/sources") {
      const sources = filterSources(await (options.repositories?.listSources ?? listSources)(getDb(options)), url);
      sendJson(response, 200, { sources });
      return true;
    }

    if (request.method === "GET" && pathname === "/api/persona-files") {
      const personaFiles = await (options.repositories?.listPersonaFiles ?? listPersonaFiles)(getDb(options));
      sendJson(response, 200, { personaFiles });
      return true;
    }

    const personaMatch = pathname.match(/^\/api\/persona-files\/([^/]+)$/u);

    if (request.method === "GET" && personaMatch) {
      const personaFile = await (options.repositories?.getPersonaFileBySlug ?? getPersonaFileBySlug)(
        getDb(options),
        decodeURIComponent(personaMatch[1] ?? "")
      );

      if (!personaFile) {
        sendJson(response, 404, { error: "not_found", message: "Persona file not found." });
        return true;
      }

      sendJson(response, 200, { personaFile });
      return true;
    }
  } catch (error) {
    sendApiError(response, error);
    return true;
  }

  return false;
}

async function handleSchedulerRun(
  request: IncomingMessage,
  response: ServerResponse,
  options: MinimalApiOptions
): Promise<void> {
  const body = await readJsonBody<SchedulerRequestBody>(request);
  const job = typeof body.job === "string" ? body.job : "";
  const service = options.schedulerService ?? createDefaultSchedulerService();

  if (job === "all_due") {
    const result = await service.runAllDue({
      dryRun: body.dryRun === true,
      debug: body.debug === true
    });
    sendJson(response, 200, result);
    return;
  }

  if (!(SCHEDULER_JOB_TYPES as readonly string[]).includes(job)) {
    throw new SchedulerValidationError("Valid scheduler job is required.");
  }

  const result = await service.runJob({
    job: job as SchedulerJobType,
    dryRun: body.dryRun === true,
    debug: body.debug === true
  });
  sendJson(response, 200, result);
}

async function handleProactive(
  request: IncomingMessage,
  response: ServerResponse,
  options: MinimalApiOptions
): Promise<void> {
  const body = await readJsonBody<ProactiveRequestBody>(request);
  const eventType = typeof body.type === "string" ? body.type : "";

  if (!isProactiveEventType(eventType)) {
    throw new ProactiveValidationError("Valid proactive type is required.");
  }

  const service = options.proactiveService ?? createDefaultProactiveEngine();
  const result = await service.generateProactiveMessage({
    event_type: eventType,
    conversation_id: typeof body.conversation_id === "string" ? body.conversation_id : undefined,
    dryRun: body.dryRun === true,
    debug: body.debug === true
  });

  sendJson(response, 200, result);
}

async function handleMemoryCollection(
  request: IncomingMessage,
  response: ServerResponse,
  options: MinimalApiOptions,
  url: URL
): Promise<void> {
  const service = getMemoryService(options);

  if (request.method === "GET") {
    const type = url.searchParams.get("type");
    const memories = type && isMemoryType(type)
      ? await service.listActiveMemoryByType(type)
      : await service.listActiveMemory();
    sendJson(response, 200, { memories });
    return;
  }

  if (request.method === "POST") {
    const body = await readJsonBody<CreateMemoryInput>(request);
    validateMemoryBody(body);
    const memory = await service.createMemory(body);
    sendJson(response, 201, { memory });
    return;
  }

  sendJson(response, 405, { error: "method_not_allowed" });
}

async function handleMemoryItem(
  request: IncomingMessage,
  response: ServerResponse,
  options: MinimalApiOptions,
  id: string,
  action?: string
): Promise<void> {
  const service = getMemoryService(options);

  if (request.method === "PATCH" && !action) {
    const body = await readJsonBody<UpdateMemoryInput>(request);
    const memory = await service.updateMemory(id, body);

    if (!memory) {
      sendJson(response, 404, { error: "not_found", message: "Memory not found." });
      return;
    }

    sendJson(response, 200, { memory });
    return;
  }

  if (request.method === "POST" && action === "outdated") {
    const memory = await service.markMemoryOutdated(id);

    if (!memory) {
      sendJson(response, 404, { error: "not_found", message: "Memory not found." });
      return;
    }

    sendJson(response, 200, { memory });
    return;
  }

  sendJson(response, 405, { error: "method_not_allowed" });
}

function filterSources(sources: Source[], url: URL): Source[] {
  const sourceType = url.searchParams.get("source_type");
  const primaryOrSecondary = url.searchParams.get("primary_or_secondary");
  const includeInCorpus = url.searchParams.get("include_in_corpus");
  const query = url.searchParams.get("q")?.trim().toLowerCase();

  return sources.filter((source) => {
    if (sourceType && source.sourceType !== sourceType) {
      return false;
    }

    if (primaryOrSecondary && source.primaryOrSecondary !== primaryOrSecondary) {
      return false;
    }

    if (includeInCorpus && source.includeInCorpus !== includeInCorpus) {
      return false;
    }

    if (query) {
      const haystack = [
        source.title,
        source.sourceName,
        source.sourceType,
        source.primaryOrSecondary,
        source.includeInCorpus,
        ...source.topicTags
      ].filter(Boolean).join(" ").toLowerCase();
      return haystack.includes(query);
    }

    return true;
  });
}

function getDb(options: MinimalApiOptions): Queryable {
  return options.db ?? getDatabasePool();
}

function getMemoryService(options: MinimalApiOptions): Pick<MemoryService, "createMemory" | "updateMemory" | "listActiveMemory" | "listActiveMemoryByType" | "markMemoryOutdated"> {
  return options.memoryService ?? new MemoryService({ db: getDb(options) });
}

function validateMemoryBody(body: CreateMemoryInput): void {
  if (!body.memoryType || !isMemoryType(body.memoryType)) {
    throw new ProactiveValidationError("Valid memoryType is required.");
  }

  if (!body.title?.trim()) {
    throw new ProactiveValidationError("Memory title is required.");
  }

  if (!body.content?.trim()) {
    throw new ProactiveValidationError("Memory content is required.");
  }
}

async function readJsonBody<T>(request: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];

  for await (const chunk of request) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }

  const rawBody = Buffer.concat(chunks).toString("utf8").trim();

  if (!rawBody) {
    return {} as T;
  }

  try {
    return JSON.parse(rawBody) as T;
  } catch {
    throw new ProactiveValidationError("Request body must be valid JSON.");
  }
}

function sendApiError(response: ServerResponse, error: unknown): void {
  if (error instanceof ProactiveValidationError || error instanceof SchedulerValidationError) {
    sendJson(response, 400, { error: "bad_request", message: error.message });
    return;
  }

  if (error instanceof SamaMentorError) {
    sendJson(response, 500, { error: error.code.toLowerCase(), message: error.message });
    return;
  }

  sendJson(response, 500, {
    error: "internal_error",
    message: error instanceof Error ? error.message : "Unexpected API failure."
  });
}

function sendJson(response: ServerResponse, statusCode: number, body: unknown): void {
  response.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8"
  });
  response.end(JSON.stringify(body));
}
