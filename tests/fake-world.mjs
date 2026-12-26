/**
 * A small working stand-in for a Foundry world, enough to run the calendar,
 * travel and dungeon code end to end: settings, world time, hooks, actors,
 * dice and chat. Import it before any module that reads Foundry globals.
 */
const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

class Field {
  constructor(options = {}) { this.options = options; }
  read(value) {
    if (value !== undefined) return clone(value);
    const { initial } = this.options;
    if (initial === null) return null;
    return clone(typeof initial === "function" ? initial() : initial) ?? this.empty;
  }
}
class NumberField extends Field { empty = 0; }
class StringField extends Field { empty = ""; }
class HTMLField extends StringField {}
class BooleanField extends Field { empty = false; }
class ObjectField extends Field { empty = {}; }
class SchemaField extends Field {
  constructor(fields, options) { super(options); this.fields = fields; }
  read(value = {}) { return Object.fromEntries(Object.entries(this.fields).map(([k, f]) => [k, f.read(value?.[k])])); }
}
class ArrayField extends Field {
  constructor(element, options) { super(options); this.element = element; }
  read(value) { return (value ?? this.options.initial ?? []).map(v => this.element.read(v)); }
}
class SetField extends ArrayField { read(value) { return new Set(super.read(value)); } }

class TypeDataModel {
  constructor(data = {}, parent = null) {
    Object.defineProperty(this, "parent", { value: parent });
    Object.assign(this, new SchemaField(this.constructor.defineSchema()).read(data));
    Object.defineProperty(this, "source", { value: clone(this) });
  }
  toObject() { return clone(this.source); }
}

const setPath = (object, path, value) => {
  const keys = path.split(".");
  const last = keys.pop();
  const parent = keys.reduce((o, k) => (o[k] ??= {}), object);
  if (last.startsWith("-=")) delete parent[last.slice(2)];
  else parent[last] = value;
};

class Doc {
  constructor(data, parent = null) {
    Object.assign(this, { id: `id${++Doc.count}`, flags: {}, img: "icons/svg/mystery-man.svg" }, data);
    this.parent = this.actor = parent;
    this.uuid = `${this.documentName ?? "Doc"}.${this.id}`;
  }
  getFlag(scope, key) { return this.flags[scope]?.[key]; }
  async setFlag(scope, key, value) { return this.update({ [`flags.${scope}.${key}`]: value }); }
  async update(changes, options = {}) {
    changes = { ...changes };
    Hooks.callAll(`preUpdate${this.documentName}`, this, changes, options);
    const source = { system: this.system?.toObject?.() ?? this.system, flags: this.flags };
    for (const [path, value] of Object.entries(changes)) setPath(path.includes(".") ? source : this, path, clone(value));
    this.flags = source.flags;
    this.prepare(source.system);
    Hooks.callAll(`update${this.documentName}`, this, changes, options, game.user.id);
    return this;
  }
  prepare(system) { this.system = system; }
}
Doc.count = 0;

export class FakeItem extends Doc {
  documentName = "Item";
  async update(changes) {
    await super.update(changes);
    this.parent?.prepare(this.parent.system.source);
    return this;
  }
  prepare(system) {
    const Model = CONFIG.Item.dataModels[this.type];
    this.system = Model ? new Model(system, this) : { isPhysical: ["gear", "weapon", "armor"].includes(this.type), quantity: 1, encumbrance: 1, perItem: 1, location: "stowed", ...system };
  }
}

export class FakeActor extends Doc {
  documentName = "Actor";
  isOwner = true;
  hasPlayerOwner = true;
  tokens = [];
  statuses = new Set();
  effects = [];
  static async create(data) { return addActor(data); }
  prepare(system) {
    this.system = new (CONFIG.Actor.dataModels[this.type])(system, this);
    this.system.prepareDerivedData?.();
  }
  async createEmbeddedDocuments(type, list) {
    if (type !== "Item") return [];
    const made = list.map(data => {
      const item = new FakeItem(clone(data), this);
      item.prepare(item.system);
      this.items.push(item);
      return item;
    });
    this.prepare(this.system.source);
    for (const item of made) Hooks.callAll("createItem", item, {}, game.user.id);
    return made;
  }
  async deleteEmbeddedDocuments(type, ids) {
    if (type !== "Item") return;
    const gone = this.items.filter(i => ids.includes(i.id));
    for (const item of gone) this.items.splice(this.items.indexOf(item), 1);
    this.prepare(this.system.source);
    for (const item of gone) Hooks.callAll("deleteItem", item, {}, game.user.id);
  }
  async toggleStatusEffect(id, { active }) { this.statuses[active ? "add" : "delete"](id); }
  async unsetFlag(scope, key) { delete this.flags[scope]?.[key]; }
  getDependentTokens() { return this.tokens; }
  testUserPermission() { return true; }
  get _source() { return { system: this.system.source, flags: this.flags }; }
  getRollData() { return {}; }
}

const collection = () => Object.assign([], {
  get(id) { return this.find(d => d.id === id); }, has(id) { return this.some(d => d.id === id); }
});

/** Everything posted to chat, newest last. */
export const chat = collection();
/** Dice results to use up before rolling at random. */
export const dice = [];
export const warnings = [];

export function addActor({ items = [], system = {}, ...data }) {
  const actor = new (CONFIG.Actor.documentClass ?? FakeActor)(data);
  actor.items = collection();
  for (const i of items) {
    const item = new FakeItem(i, actor);
    item.prepare(i.system);
    actor.items.push(item);
  }
  actor.prepare(system);
  game.actors.push(actor);
  Hooks.callAll("createActor", actor);
  return actor;
}

const hooks = new Map();
let hookId = 0;
globalThis.Hooks = {
  on(name, fn) { hooks.set(++hookId, { name, fn }); return hookId; },
  once(name, fn) { const id = Hooks.on(name, (...a) => { hooks.delete(id); fn(...a); }); return id; },
  off(name, id) { hooks.delete(id); },
  callAll(name, ...args) { for (const h of [...hooks.values()]) if (h.name === name) h.fn(...args); }
};

globalThis.Roll = class {
  constructor(formula, data = {}) { this.formula = formula; this.data = data; }
  async evaluate() {
    this.dice = [];
    this.total = this.formula.split("+").map(t => t.trim()).reduce((sum, term) => {
      const [, n, sides] = term.match(/^(\d+)d(\d+)$/) ?? [];
      if (!sides) return sum + Number(term.startsWith("@") ? this.data[term.slice(1)] : term);
      const total = dice.length ? dice.shift() : Array.from({ length: Number(n) }, () => 1 + Math.floor(Math.random() * sides)).reduce((a, b) => a + b, 0);
      this.dice.push({ total });
      return sum + total;
    }, 0);
    return this;
  }
};
class FakeMessage extends Doc { documentName = "ChatMessage"; }
globalThis.ChatMessage = {
  create: async data => { const message = new FakeMessage(data); chat.push(message); return message; },
  getSpeaker: ({ actor }) => ({ alias: actor?.name }),
  getWhisperRecipients: () => [{ id: "gm" }]
};
globalThis.CONFIG = { Actor: { dataModels: {} }, Item: { dataModels: {} }, WWN: {}, sounds: {}, queries: {}, time: {} };
globalThis.CONST = { DOCUMENT_OWNERSHIP_LEVELS: { OBSERVER: 2 } };
globalThis.Actor = FakeActor;
globalThis.ui = { notifications: { warn: m => warnings.push(m), info: m => warnings.push(m), error: m => warnings.push(m) } };
globalThis.fromUuidSync = uuid => [...game.actors, ...game.tables, ...game.items].find(d => d.uuid === uuid) ?? null;
globalThis.fromUuid = async uuid => fromUuidSync(uuid);

const settings = new Map();
let strings = {};
export const useStrings = data => { strings = data; };
let worldTime = 0;

globalThis.game = {
  actors: collection(), tables: collection(), items: collection(), messages: chat, packs: [],
  user: { id: "gm", isGM: true, isActiveGM: true, name: "GM" }, users: { get: id => (id === game.user.id ? game.user : null), activeGM: null },
  i18n: {
    localize: k => strings[k] ?? k,
    format: (k, d) => Object.entries(d).reduce((s, [n, v]) => s.replaceAll(`{${n}}`, v), strings[k] ?? k)
  },
  settings: {
    register(scope, key, data) { settings.set(key, { value: clone(data.default), ...data }); },
    registerMenu() {},
    get(scope, key) { return settings.get(key).value; },
    async set(scope, key, value) { const s = settings.get(key); s.value = clone(value); s.onChange?.(value); return value; }
  },
  time: {
    get worldTime() { return worldTime; },
    initializeCalendar() { this.calendar = new CONFIG.time.worldCalendarClass(CONFIG.time.worldCalendarConfig); },
    async advance(delta, options) { return this.set(worldTime + delta, options); },
    async set(time, options = {}) {
      const delta = time - worldTime;
      worldTime = time;
      Hooks.callAll("updateWorldTime", worldTime, delta, options, "gm");
      return worldTime;
    }
  }
};

class ApplicationV2 { constructor(options) { this.options = options; } }
globalThis.foundry = {
  abstract: { TypeDataModel },
  data: { fields: { NumberField, StringField, HTMLField, BooleanField, ObjectField, SchemaField, ArrayField, SetField }, CalendarData: class { constructor(c) { Object.assign(this, c); } } },
  utils: {
    escapeHTML: s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`),
    getProperty: (o, path) => (path in o ? o[path] : path.split(".").reduce((v, k) => v?.[k], o)),
    setProperty: (o, path, value) => { o[path] = value; return true; },
    randomID: () => `r${++hookId}${Math.random().toString(36).slice(2, 8)}`,
    debounce: fn => fn, deepClone: clone
  },
  applications: {
    instances: new Map(),
    api: { ApplicationV2, HandlebarsApplicationMixin: B => class extends B {}, DialogV2: {} },
    sheets: { ActorSheetV2: ApplicationV2 },
    apps: { DocumentSheetConfig: { registerSheet() {} } },
    ux: {},
    handlebars: { renderTemplate: async (path, context) => JSON.stringify(context) }
  }
};

/** Let queued hook work (lights, weather) finish. */
export const settle = () => new Promise(resolve => { setTimeout(resolve, 5); });
