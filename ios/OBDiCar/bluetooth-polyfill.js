/* navigator.bluetooth pour l'appli iPhone : le Bluetooth est fait par l'appli (CoreBluetooth, BLEBridge.swift),
   cette couche donne à la page la même interface que Chrome / Bluefy (Web Bluetooth).
   Seul ce dont la page a besoin est fourni : requestDevice, gatt.connect/disconnect, services, caractéristiques,
   notifications et écriture. */
(() => {
  'use strict';
  const H = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.ble;
  if (!H) return;
  window.__obdApp = 'ios';

  const BASE = '-0000-1000-8000-00805f9b34fb';
  const norm = u => {
    if (typeof u === 'number') u = u.toString(16);
    u = String(u).toLowerCase();
    if (/^[0-9a-f]{4}$/.test(u)) return '0000' + u + BASE;
    if (/^[0-9a-f]{8}$/.test(u)) return u + BASE;
    return u;
  };
  const err = (name, msg) => { try { return new DOMException(msg, name); } catch { const e = new Error(msg); e.name = name; return e; } };

  let seq = 0;
  const pend = new Map();
  const call = (op, args) => new Promise((ok, ko) => {
    const id = ++seq;
    pend.set(id, { ok, ko });
    H.postMessage(Object.assign({ id, op }, args || {}));
  });

  const devices = new Map();   // id -> BluetoothDevice

  class Characteristic extends EventTarget {
    constructor(service, d){
      super();
      this.service = service; this.uuid = d.uuid; this.value = null;
      const p = d.props || {};
      this.properties = { broadcast: !!p.broadcast, read: !!p.read, writeWithoutResponse: !!p.writeWithoutResponse, write: !!p.write,
        notify: !!p.notify, indicate: !!p.indicate, authenticatedSignedWrites: false, reliableWrite: false, writableAuxiliaries: false };
    }
    get _ref(){ return { dev: this.service.device.id, s: this.service.uuid, c: this.uuid }; }
    _dev(){ const d = this.service.device; if (!d.gatt.connected) throw err('NetworkError', 'GATT Server is disconnected.'); return d; }
    async startNotifications(){ this._dev(); await call('notify', Object.assign({ on: true }, this._ref)); return this; }
    async stopNotifications(){ this._dev(); await call('notify', Object.assign({ on: false }, this._ref)); return this; }
    async readValue(){ this._dev(); const r = await call('read', this._ref); this.value = new DataView(new Uint8Array(r).buffer); return this.value; }
    async _write(v, mode){
      this._dev();
      const b = v instanceof ArrayBuffer ? new Uint8Array(v) : new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
      await call('write', Object.assign({ d: Array.from(b), mode }, this._ref));
    }
    writeValue(v){ return this._write(v, this.properties.write ? 'resp' : 'noresp'); }
    writeValueWithResponse(v){ return this._write(v, 'resp'); }
    writeValueWithoutResponse(v){ return this._write(v, 'noresp'); }
  }

  class Service {
    constructor(device, d){
      this.device = device; this.uuid = d.uuid; this.isPrimary = true;
      this._chars = (d.chars || []).map(c => new Characteristic(this, c));
    }
    async getCharacteristic(u){
      const c = this._chars.find(x => x.uuid === norm(u));
      if (!c) throw err('NotFoundError', 'No Characteristics matching UUID ' + norm(u) + ' found in Service.');
      return c;
    }
    async getCharacteristics(u){
      const l = u == null ? this._chars.slice() : this._chars.filter(x => x.uuid === norm(u));
      if (!l.length) throw err('NotFoundError', 'No Characteristics found in service.');
      return l;
    }
  }

  class Server {
    constructor(device){ this.device = device; this.connected = false; this._svcs = []; }
    async connect(){
      const r = await call('connect', { dev: this.device.id });
      this._svcs = (r || []).map(s => new Service(this.device, s));
      this.connected = true;
      return this;
    }
    disconnect(){ if (!this.connected) return; this.connected = false; call('disconnect', { dev: this.device.id }).catch(() => {}); }
    _svc(u){
      if (!this.connected) throw err('NetworkError', 'GATT Server is disconnected.');
      return this._svcs.find(x => x.uuid === norm(u));
    }
    async getPrimaryService(u){
      const s = this._svc(u);
      if (!s) throw err('NotFoundError', 'No Services matching UUID ' + norm(u) + ' found in Device.');
      return s;
    }
    async getPrimaryServices(u){
      if (u != null){ const s = this._svc(u); if (!s) throw err('NotFoundError', 'No Services found in device.'); return [s]; }
      this._svc(''); return this._svcs.slice();
    }
  }

  class Device extends EventTarget {
    constructor(d){ super(); this.id = d.id; this.name = d.name || null; this.gatt = new Server(this); }
  }

  // réponses et événements envoyés par l'appli
  window.__bleNative = {
    reply(id, error, result){
      const p = pend.get(id); if (!p) return;
      pend.delete(id);
      if (error) p.ko(err(error.name || 'NetworkError', error.message || 'Erreur Bluetooth'));
      else p.ok(result);
    },
    value(dev, s, c, bytes){
      const d = devices.get(dev); if (!d || !d.gatt.connected) return;
      const svc = d.gatt._svcs.find(x => x.uuid === s); if (!svc) return;
      const ch = svc._chars.find(x => x.uuid === c); if (!ch) return;
      ch.value = new DataView(new Uint8Array(bytes).buffer);
      ch.dispatchEvent(new Event('characteristicvaluechanged'));
    },
    disconnected(dev){
      const d = devices.get(dev); if (!d || !d.gatt.connected) return;
      d.gatt.connected = false;
      d.dispatchEvent(new Event('gattserverdisconnected'));
    },
  };

  const bluetooth = {
    async getAvailability(){ return true; },
    async requestDevice(o){
      o = o || {};
      if (!o.acceptAllDevices && !(o.filters && o.filters.length)) throw new TypeError('requestDevice : filters ou acceptAllDevices requis.');
      const filters = (o.filters || []).map(f => ({ name: f.name || null, namePrefix: f.namePrefix || null, services: (f.services || []).map(norm) }));
      const r = await call('request', { all: !!o.acceptAllDevices, filters });
      let d = devices.get(r.id);
      if (!d){ d = new Device(r); devices.set(r.id, d); } else if (r.name) d.name = r.name;
      return d;
    },
  };
  try { Object.defineProperty(navigator, 'bluetooth', { value: bluetooth, configurable: true }); } catch { navigator.bluetooth = bluetooth; }
})();
