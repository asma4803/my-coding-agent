import type { CompletionRequest, CompletionResponse, ModelProvider } from "./types.js";

export type FakeResponder =
  | CompletionResponse[]
  | ((request: CompletionRequest, callIndex: number) => CompletionResponse | Promise<CompletionResponse>);

export class FakeProvider implements ModelProvider {
  readonly requests: CompletionRequest[] = [];
  private readonly responder: FakeResponder;

  constructor(responder: FakeResponder) {
    this.responder = responder;
  }

  async complete(request: CompletionRequest): Promise<CompletionResponse> {
    this.requests.push(structuredClone(request));
    const callIndex = this.requests.length - 1;

    if (typeof this.responder === "function") {
      return this.responder(request, callIndex);
    }

    const response = this.responder[callIndex];
    if (!response) {
      throw new Error(`FakeProvider has no scripted response for call ${callIndex + 1}`);
    }
    return structuredClone(response);
  }
}
