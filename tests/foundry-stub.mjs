/**
 * Minimal stand-in for the Foundry globals the data models touch at import
 * time, so their derived-data logic can be unit tested outside Foundry.
 */
class Field { constructor(...args) { this.args = args; } }
globalThis.foundry = {
  abstract: { TypeDataModel: class {} },
  data: {
    fields: {
      NumberField: Field, StringField: Field, SchemaField: Field, HTMLField: Field,
      ArrayField: Field, BooleanField: Field, SetField: Field
    }
  }
};
