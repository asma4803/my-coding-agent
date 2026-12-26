import type { Message } from "./providers/types.js";

export class History {
  private readonly messages: Message[] = [];

  append(message: Message): void {
    this.messages.push(structuredClone(message));
  }

  snapshot(): Message[] {
    return structuredClone(this.messages);
  }
}
