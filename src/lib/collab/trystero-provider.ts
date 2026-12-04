// a yjs provider that finds the other browsers through trystero. trystero
// meets peers through public nostr relays, so there is no signaling server to
// host or to go down for good, and the data itself goes straight from browser
// to browser over webrtc. the password encrypts the meeting messages, the
// room id and password both come from the share code

import * as Y from 'yjs';
import * as awarenessProtocol from 'y-protocols/awareness';
import { joinRoom, type Room } from 'trystero';

const APP_ID = 'texbrain-collab-v1';

// first byte of every message
const MSG_STATE_VECTOR = 0; // "here is what I have, send me the rest"
const MSG_UPDATE = 1;       // a yjs update
const MSG_AWARENESS = 2;    // cursors and names

type Listener = (e: any) => void;

export interface TrysteroProviderOptions {
  password?: string;
  // for networks that block direct connections, a relay that forwards them
  turnServers?: { urls: string | string[]; username?: string; credential?: string }[];
}

export class TrysteroProvider {
  readonly doc: Y.Doc;
  readonly awareness: awarenessProtocol.Awareness;
  synced = false;

  private room: Room;
  private send: (data: Uint8Array, target?: string | string[] | null) => void;
  private listeners = new Map<string, Set<Listener>>();
  private peerClients = new Map<string, Set<number>>();
  private receivingFrom: string | null = null;
  private onDocUpdate: (update: Uint8Array, origin: unknown) => void;
  private onAwarenessUpdate: (c: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => void;
  private destroyed = false;

  constructor(roomId: string, doc: Y.Doc, opts: TrysteroProviderOptions = {}) {
    this.doc = doc;
    this.awareness = new awarenessProtocol.Awareness(doc);

    this.room = joinRoom({
      appId: APP_ID,
      password: opts.password,
      // a pdf travels through the same channel, give it room
      maxReceiveBytes: 128 * 1024 * 1024,
      ...(opts.turnServers?.length ? { turnConfig: opts.turnServers } : {})
    }, roomId);

    const action = this.room.makeAction<Uint8Array>('y');
    this.send = (data, target) => { void action.send(data, target ? { target } : undefined).catch(() => { /* peer left */ }); };

    action.onMessage((data, ctx) => this.handle(data as Uint8Array | ArrayBuffer, ctx.peerId));

    this.room.onPeerJoin(({ peerId }) => {
      // both sides ask each other, whoever has more gives it
      this.send(frame(MSG_STATE_VECTOR, Y.encodeStateVector(this.doc)), peerId);
      const ids = [...this.awareness.getStates().keys()];
      if (ids.length) this.send(frame(MSG_AWARENESS, awarenessProtocol.encodeAwarenessUpdate(this.awareness, ids)), peerId);
      this.emit('peers', { count: this.peerCount() });
    }, { replay: true });

    this.room.onPeerLeave(({ peerId }) => {
      const ids = this.peerClients.get(peerId);
      if (ids) awarenessProtocol.removeAwarenessStates(this.awareness, [...ids], this);
      this.peerClients.delete(peerId);
      this.emit('peers', { count: this.peerCount() });
    });

    this.room.onError((err) => this.emit('error', err));

    this.onDocUpdate = (update, origin) => {
      if (origin === this) return; // came from a peer, they have it
      this.send(frame(MSG_UPDATE, update));
    };
    doc.on('update', this.onDocUpdate);

    this.onAwarenessUpdate = ({ added, updated, removed }, origin) => {
      if (origin === this) {
        // remember whose clients these are, so they go when that peer leaves
        if (this.receivingFrom) {
          const set = this.peerClients.get(this.receivingFrom) ?? new Set<number>();
          [...added, ...updated].forEach(id => set.add(id));
          this.peerClients.set(this.receivingFrom, set);
        }
        return;
      }
      const changed = [...added, ...updated, ...removed];
      this.send(frame(MSG_AWARENESS, awarenessProtocol.encodeAwarenessUpdate(this.awareness, changed)));
    };
    this.awareness.on('update', this.onAwarenessUpdate);

    window.addEventListener('beforeunload', this.onUnload);
  }

  private onUnload = () => {
    awarenessProtocol.removeAwarenessStates(this.awareness, [this.doc.clientID], 'window unload');
  };

  private peerCount(): number {
    return Object.keys(this.room.getPeers()).length;
  }

  private handle(raw: Uint8Array | ArrayBuffer, peerId: string) {
    if (this.destroyed) return;
    const data = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
    if (data.length < 1) return;
    const body = data.subarray(1);
    switch (data[0]) {
      case MSG_STATE_VECTOR:
        this.send(frame(MSG_UPDATE, Y.encodeStateAsUpdate(this.doc, body)), peerId);
        break;
      case MSG_UPDATE:
        Y.applyUpdate(this.doc, body, this);
        if (!this.synced) {
          this.synced = true;
          this.emit('synced', { synced: true });
        }
        break;
      case MSG_AWARENESS:
        this.receivingFrom = peerId;
        try { awarenessProtocol.applyAwarenessUpdate(this.awareness, body, this); }
        finally { this.receivingFrom = null; }
        break;
    }
  }

  on(event: string, cb: Listener) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event)!.add(cb);
  }

  off(event: string, cb: Listener) {
    this.listeners.get(event)?.delete(cb);
  }

  private emit(event: string, payload: unknown) {
    this.listeners.get(event)?.forEach(cb => { try { cb(payload); } catch { /* a listener must not break syncing */ } });
  }

  disconnect() {
    void this.room.leave().catch(() => { /* already gone */ });
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    window.removeEventListener('beforeunload', this.onUnload);
    awarenessProtocol.removeAwarenessStates(this.awareness, [this.doc.clientID], 'destroy');
    this.doc.off('update', this.onDocUpdate);
    this.awareness.off('update', this.onAwarenessUpdate);
    this.awareness.destroy();
    this.disconnect();
    this.listeners.clear();
  }
}

function frame(type: number, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(body.length + 1);
  out[0] = type;
  out.set(body, 1);
  return out;
}
