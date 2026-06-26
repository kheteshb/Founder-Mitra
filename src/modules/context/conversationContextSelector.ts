import { listMessagesForConversation } from "../../db/repositories/conversations";
import type { Message } from "../../db/repositories/conversations";
import type { Queryable } from "../../db/repositories/types";
import type { ContextConversationMessage } from "./contextTypes";
import { mapConversationMessage } from "./contextTypes";

export interface ConversationContextRepository {
  listMessagesForConversation(db: Queryable, conversationId: string): Promise<Message[]>;
}

const defaultRepository: ConversationContextRepository = {
  listMessagesForConversation
};

export class ConversationContextSelector {
  private readonly db: Queryable;

  private readonly repository: ConversationContextRepository;

  public constructor(db: Queryable, repository: ConversationContextRepository = defaultRepository) {
    this.db = db;
    this.repository = repository;
  }

  public async selectRecentMessages(
    conversationId: string | undefined,
    limit = 12
  ): Promise<ContextConversationMessage[]> {
    if (!conversationId) {
      return [];
    }

    const messages = await this.repository.listMessagesForConversation(this.db, conversationId);
    return messages.slice(-limit).map(mapConversationMessage);
  }
}
