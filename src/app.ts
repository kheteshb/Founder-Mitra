import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import { SERVICE_NAME, type HealthResponse } from "./core/types";
import { handleMinimalApiRequest, type MinimalApiOptions } from "./modules/api/minimalApi";
import { handleMentorChatRequest, handleMentorChatStreamRequest, type MentorApiOptions } from "./modules/mentor";
import { renderUiHtml, UI_CLIENT_JS, UI_CSS } from "./ui/appShell";

export interface CreateAppOptions extends MentorApiOptions, MinimalApiOptions {}

export function createApp(options: CreateAppOptions = {}): Server {
  return createServer((request, response) => {
    void handleRequest(request, response, options);
  });
}

async function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
  options: CreateAppOptions
): Promise<void> {
  if (request.method === "GET" && request.url === "/health") {
    sendJson(response, 200, {
      status: "ok",
      service: SERVICE_NAME
    } satisfies HealthResponse);
    return;
  }

  if (request.method === "GET" && (request.url === "/" || request.url === "/index.html")) {
    sendHtml(response, 200, renderUiHtml());
    return;
  }

  if (request.method === "GET" && request.url === "/ui/styles.css") {
    sendText(response, 200, UI_CSS, "text/css; charset=utf-8");
    return;
  }

  if (request.method === "GET" && request.url === "/ui/client.js") {
    sendText(response, 200, UI_CLIENT_JS, "application/javascript; charset=utf-8");
    return;
  }

  if (request.method === "POST" && request.url === "/api/chat") {
    await handleMentorChatRequest(request, response, options);
    return;
  }

  if (request.method === "POST" && request.url === "/api/chat/stream") {
    await handleMentorChatStreamRequest(request, response, options);
    return;
  }

  if (await handleMinimalApiRequest(request, response, options)) {
    return;
  }

  sendJson(response, 404, {
    error: "not_found"
  });
}

function sendHtml(response: ServerResponse, statusCode: number, body: string): void {
  sendText(response, statusCode, body, "text/html; charset=utf-8");
}

function sendText(response: ServerResponse, statusCode: number, body: string, contentType: string): void {
  response.writeHead(statusCode, {
    "content-type": contentType
  });
  response.end(body);
}

function sendJson(response: ServerResponse, statusCode: number, body: unknown): void {
  response.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8"
  });
  response.end(JSON.stringify(body));
}
