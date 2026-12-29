import { decodeSnapshotMessage } from '../shared/protocol';
import type { ClientMessage, ServerMessage } from '../shared/protocol';

export interface NetworkCallbacks {
  onStatus: (connected: boolean) => void;
  onMessage: (msg: ServerMessage) => void;
}

export class NetworkClient {
  private ws: WebSocket | null = null;
  private callbacks: NetworkCallbacks;
  private reconnectTimer: number | null = null;
  private disposed = false;

  constructor(callbacks: NetworkCallbacks) {
    this.callbacks = callbacks;
    this.connect();
  }

  private connect(): void {
    if (this.disposed) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.addEventListener('open', () => {
      this.callbacks.onStatus(true);
    });

    ws.addEventListener('message', (ev) => {
      try {
        const raw = JSON.parse(String(ev.data));
        // Snapshots arrive in compact tuple form (see shared/protocol.ts);
        // everything else is already in engine-ready shape.
        const msg = (raw.type === 'snapshot' ? decodeSnapshotMessage(raw) : raw) as ServerMessage;
        this.callbacks.onMessage(msg);
      } catch {
        // Ignore malformed packets
      }
    });

    ws.addEventListener('close', () => {
      this.callbacks.onStatus(false);
      if (!this.disposed) {
        this.reconnectTimer = window.setTimeout(() => this.connect(), 1800);
      }
    });

    ws.addEventListener('error', () => {
      ws.close();
    });
  }

  public send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  public dispose(): void {
    this.disposed = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
    }
    this.ws?.close();
  }
}
