/**
 * Per-application conversation store.
 *
 * One chat belongs to exactly one (server, application) pair: the key is built
 * from both, so no two applications can share history, and a request for one
 * application never carries another application's facts or turns.
 */

/** Bounds that keep one long-running session from growing without limit. */
export const CHAT_LIMITS = {
  /** User and assistant messages kept per conversation. */
  maxMessages: 20,
  /** Total stored characters per conversation. */
  maxChars: 24_000,
  /** One user message. */
  maxMessageChars: 4_000,
  /** Distinct conversations kept in memory (least recently used go first). */
  maxChats: 60,
}

/** The isolated key for one application conversation. */
export function chatKey(serverId, appId) {
  return `${serverId}::${appId}`
}

/**
 * Keep the most recent turns that fit both limits, always starting from the
 * newest so a burst of long messages cannot evict the current context first.
 * @param {Array<{role: string, text: string}>} messages
 * @returns {Array<{role: string, text: string}>}
 */
export function trimChat(messages, limits = CHAT_LIMITS) {
  const kept = []
  let chars = 0
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (message === null || typeof message !== 'object') continue
    const size = typeof message.text === 'string' ? message.text.length : 0
    if (kept.length >= limits.maxMessages) break
    if (kept.length > 0 && chars + size > limits.maxChars) break
    kept.unshift(message)
    chars += size
  }
  return kept
}

let turnCounter = 0

/** One durable message id per stored turn. */
function newTurnId(role) {
  turnCounter += 1
  return `dshsm-${Date.now().toString(36)}-${turnCounter}-${role}`
}
export class ChatStore {
  constructor(limits = CHAT_LIMITS) {
    this.limits = limits
    this.chats = new Map()
  }

  /** The stored turns for one conversation, oldest first. */
  history(key) {
    return this.chats.get(key)?.messages ?? []
  }

  /**
   * Append one completed turn and return the trimmed conversation.
   *
   * Each stored turn keeps a durable id: the model request must carry a
   * conversation `Message`, whose identity survives replayed history.
   * @param {string} key - from `chatKey`.
   * @param {string} userText - the user's message.
   * @param {string} assistantText - the model's answer.
   */
  append(key, userText, assistantText) {
    const current = this.chats.get(key)?.messages ?? []
    const messages = trimChat(
      [
        ...current,
        { role: 'user', text: userText, id: newTurnId('u') },
        { role: 'assistant', text: assistantText, id: newTurnId('a') },
      ],
      this.limits,
    )
    this.chats.delete(key)
    this.chats.set(key, { messages, updatedAt: Date.now() })
    while (this.chats.size > this.limits.maxChats) {
      const oldest = this.chats.keys().next().value
      if (oldest === undefined) break
      this.chats.delete(oldest)
    }
    return messages
  }

  /** Forget one conversation. */
  clear(key) {
    this.chats.delete(key)
  }

  /** Forget every conversation belonging to one server. */
  dropServer(serverId) {
    const prefix = `${serverId}::`
    for (const key of [...this.chats.keys()]) {
      if (key.startsWith(prefix)) this.chats.delete(key)
    }
  }

  dispose() {
    this.chats.clear()
  }

  get size() {
    return this.chats.size
  }
}
