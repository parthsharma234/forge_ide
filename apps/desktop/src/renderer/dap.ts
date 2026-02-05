import type { ForgeAPI } from '../preload/index';

type DapRequest = {
  seq: number;
  type: 'request';
  command: string;
  arguments?: any;
};

type DapResponse = {
  seq: number;
  type: 'response';
  request_seq: number;
  command: string;
  success: boolean;
  message?: string;
  body?: any;
};

type DapEvent = {
  seq: number;
  type: 'event';
  event: string;
  body?: any;
};

type DapMessage = DapResponse | DapEvent;

type PendingRequest = {
  resolve: (value: any) => void;
  reject: (error: any) => void;
};

export class DapClient {
  private forge: ForgeAPI;
  private seq = 1;
  private pending = new Map<number, PendingRequest>();
  private listeners: Array<(event: DapEvent) => void> = [];

  constructor(forge: ForgeAPI) {
    this.forge = forge;
    this.forge.onDebugMessage((payload) => {
      const message = payload.message as DapMessage;
      if (message.type === 'response') {
        const pending = this.pending.get(message.request_seq);
        if (pending) {
          this.pending.delete(message.request_seq);
          if (message.success) pending.resolve(message.body);
          else pending.reject(message.message ?? 'DAP error');
        }
        return;
      }
      if (message.type === 'event') {
        this.listeners.forEach((listener) => listener(message));
      }
    });
  }

  onEvent(listener: (event: DapEvent) => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((entry) => entry !== listener);
    };
  }

  sendRequest(command: string, args?: any): Promise<any> {
    const request: DapRequest = {
      seq: this.seq++,
      type: 'request',
      command,
      arguments: args,
    };
    void this.forge.debugSend(request);
    return new Promise((resolve, reject) => {
      this.pending.set(request.seq, { resolve, reject });
    });
  }
}
