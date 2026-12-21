/** Shorthand builders for the data fields every model uses. */
const { NumberField, StringField, SchemaField } = foundry.data.fields;

export const int = (initial = 0, opts = {}) =>
  new NumberField({ required: true, nullable: false, integer: true, initial, ...opts });

export const num = (initial = 0, opts = {}) =>
  new NumberField({ required: true, nullable: false, initial, ...opts });

export const str = (initial = "", opts = {}) =>
  new StringField({ required: true, blank: true, initial, ...opts });

export const choice = (choices, initial) =>
  new StringField({ required: true, blank: false, choices, initial });

/** A current/max pool such as hit points. */
export const pool = (value = 0, max = 0) => new SchemaField({ value: int(value, { min: 0 }), max: int(max, { min: 0 }) });
