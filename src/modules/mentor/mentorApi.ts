import type { IncomingMessage, ServerResponse } from "node:http";

import { SamaMentorError } from "../../core/errors";
import { MentorValidationError, type MentorRuntime } from "./mentorTypes";
import { createDefaultMentorRuntime } from "./mentorRuntimeService";

export interface MentorApiOptions {
  runtime?: MentorRuntime;
}

interface ChatRequestBody {
  conversation_id?: unknown;
  message?: unknown;
  debug?: unknown;
  runCritic?: unknown;
  memoryWriteback?: unknown;
  showPrompt?: unknown;
}

export async function handleMentorChatRequest(
  request: IncomingMessage,
  response: ServerResponse,
  options: MentorApiOptions = {}
): Promise<void> {
  try {
    const body = await readJsonBody<ChatRequestBody>(request);
    const message = typeof body.message === "string" ? body.message : "";

    if (!message.trim()) {
      throw new MentorValidationError("message is required.");
    }

    const debug = body.debug === true;
    const runCritic = body.runCritic === false ? false : true;
    const memoryWriteback = body.memoryWriteback === false ? false : true;
    const runtime = options.runtime ?? createDefaultMentorRuntime();
    const result = await runtime.handleUserMessage({
      conversation_id: typeof body.conversation_id === "string" ? body.conversation_id : undefined,
      message,
      debug,
      runCritic,
      memoryWriteback,
      showPrompt: body.showPrompt === true
    });
    const responseBody: Record<string, unknown> = {
      conversation_id: result.conversation_id,
      response: result.response,
      intent: result.intent,
      context_summary: result.context_summary
    };

    if (debug) {
      responseBody.debug_info = result.debug_info;
    }

    sendJson(response, 200, responseBody);
  } catch (error) {
    sendMentorError(response, error);
  }
}

export async function handleMentorChatStreamRequest(
  request: IncomingMessage,
  response: ServerResponse,
  options: MentorApiOptions = {}
): Promise<void> {
  try {
    const body = await readJsonBody<ChatRequestBody>(request);
    const message = typeof body.message === "string" ? body.message : "";

    if (!message.trim()) {
      throw new MentorValidationError("message is required.");
    }

    const debug = body.debug === true;
    const runCritic = body.runCritic === false ? false : true;
    const memoryWriteback = body.memoryWriteback === false ? false : true;
    const runtime = options.runtime ?? createDefaultMentorRuntime();

    response.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no"
    });
    response.flushHeaders?.();

    const writeEvent = (event: string, data: unknown): void => {
      response.write(`event: ${event}\n`);
      response.write(`data: ${JSON.stringify(data)}\n\n`);
    };
    const segmentWriter = createSegmentedSseWriter(writeEvent);

    if (runtime.handleUserMessageStream) {
      const result = await runtime.handleUserMessageStream({
        conversation_id: typeof body.conversation_id === "string" ? body.conversation_id : undefined,
        message,
        debug,
        runCritic,
        memoryWriteback,
        showPrompt: body.showPrompt === true,
        onRuntimeEvent: (event) => writeEvent("trace", event),
        onToken: (text) => segmentWriter.write(text),
        onGenerationComplete: (info) => writeEvent("ready", info)
      });
      segmentWriter.flush();
      writeEvent("final", buildChatResponseBody(result, debug));
      response.end();
      return;
    }

    const result = await runtime.handleUserMessage({
      conversation_id: typeof body.conversation_id === "string" ? body.conversation_id : undefined,
      message,
      debug,
      runCritic,
      memoryWriteback,
      showPrompt: body.showPrompt === true
    });
    segmentWriter.write(result.response);
    segmentWriter.flush();
    writeEvent("final", buildChatResponseBody(result, debug));
    response.end();
  } catch (error) {
    if (response.headersSent) {
      response.write(`event: error\n`);
      response.write(`data: ${JSON.stringify(buildMentorErrorBody(error))}\n\n`);
      response.end();
      return;
    }

    sendMentorError(response, error);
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
    throw new MentorValidationError("Request body must be valid JSON.");
  }
}

function sendMentorError(response: ServerResponse, error: unknown): void {
  const status = error instanceof MentorValidationError ? 400 : 500;
  sendJson(response, status, buildMentorErrorBody(error));
}

function createSegmentedSseWriter(
  writeEvent: (event: string, data: unknown) => void
): { write(text: string): void; flush(): void } {
  const delimiter = "<segment_break>";
  let buffer = "";
  let emittedSegments = 1;

  const emitToken = (text: string): void => {
    if (text) {
      writeEvent("token", { text });
    }
  };

  const emitSafePrefix = (force = false): void => {
    if (!buffer) {
      return;
    }

    const delimiterIndex = buffer.indexOf(delimiter);

    if (delimiterIndex >= 0) {
      emitToken(buffer.slice(0, delimiterIndex));
      buffer = buffer.slice(delimiterIndex + delimiter.length);

      if (emittedSegments < 3) {
        emittedSegments += 1;
        writeEvent("segment_break", { segment: emittedSegments });
      }

      emitSafePrefix(force);
      return;
    }

    if (force) {
      emitToken(buffer);
      buffer = "";
      return;
    }

    const keep = longestDelimiterPrefixSuffix(buffer, delimiter);

    if (keep === buffer.length) {
      return;
    }

    emitToken(buffer.slice(0, buffer.length - keep));
    buffer = buffer.slice(buffer.length - keep);
  };

  return {
    write(text: string): void {
      buffer += text;
      emitSafePrefix(false);
    },
    flush(): void {
      emitSafePrefix(true);
    }
  };
}

function longestDelimiterPrefixSuffix(value: string, delimiter: string): number {
  const maxLength = Math.min(value.length, delimiter.length - 1);

  for (let length = maxLength; length > 0; length -= 1) {
    if (delimiter.startsWith(value.slice(-length))) {
      return length;
    }
  }

  return 0;
}

function buildMentorErrorBody(error: unknown): Record<string, string> {
  if (error instanceof MentorValidationError) {
    return {
      error: "bad_request",
      message: error.message
    };
  }

  if (error instanceof SamaMentorError) {
    return {
      error: error.code.toLowerCase(),
      message: error.message
    };
  }

  return {
    error: "internal_error",
    message: error instanceof Error ? error.message : "Unexpected mentor runtime failure."
  };
}

function buildChatResponseBody(
  result: Awaited<ReturnType<MentorRuntime["handleUserMessage"]>>,
  debug: boolean
): Record<string, unknown> {
  const responseBody: Record<string, unknown> = {
    conversation_id: result.conversation_id,
    response: result.response,
    intent: result.intent,
    context_summary: result.context_summary
  };

  if (debug) {
    responseBody.debug_info = result.debug_info;
  }

  return responseBody;
}

function sendJson(response: ServerResponse, statusCode: number, body: unknown): void {
  response.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8"
  });
  response.end(JSON.stringify(body));
}
