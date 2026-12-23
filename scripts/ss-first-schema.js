"use strict";
/*
 * Minimal JSON Schema (subset) validator for SS-first schemas.
 * Supports the keywords actually used by schemas/ss_first_*.schema.json:
 * $defs/$ref (local), type (incl. arrays of types), required, properties,
 * additionalProperties:false, enum, const, pattern, minLength, minItems,
 * maxItems, uniqueItems, minimum, items, format date/date-time (basic).
 * Unknown keywords are ignored; unsupported $ref targets are errors so
 * schema drift cannot silently disable validation.
 */
const fs = require("node:fs");
const path = require("node:path");

function typeOf(v) {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  if (Number.isInteger(v)) return "integer";
  return typeof v;
}
function matchesType(v, t) {
  if (t === "number") return typeof v === "number" && Number.isFinite(v);
  if (t === "integer") return Number.isInteger(v);
  return typeOf(v) === t;
}
function resolveRef(root, ref) {
  if (!ref.startsWith("#/")) return null;
  let cur = root;
  for (const part of ref.slice(2).split("/")) {
    cur = cur && cur[part.replace(/~1/g, "/").replace(/~0/g, "~")];
    if (cur === undefined) return null;
  }
  return cur;
}
function validateAgainstSchema(value, schema, rootSchema, at, errors) {
  if (!schema || typeof schema !== "object") return;
  if (schema.$ref) {
    const target = resolveRef(rootSchema, schema.$ref);
    if (!target) { errors.push(at + ": $refが解決できません: " + schema.$ref); return; }
    validateAgainstSchema(value, target, rootSchema, at, errors);
    return;
  }
  if (schema.const !== undefined && value !== schema.const) errors.push(at + ": const " + JSON.stringify(schema.const) + " と一致しません。");
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) errors.push(at + ": enum外の値です: " + JSON.stringify(value));
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((t) => matchesType(value, t))) {
      errors.push(at + ": type " + types.join("|") + " ではありません（実際: " + typeOf(value) + "）。");
      return;
    }
  }
  if (typeof value === "string") {
    if (schema.minLength !== undefined && [...value].length < schema.minLength) errors.push(at + ": minLength " + schema.minLength + " 未満です。");
    if (schema.pattern && !(new RegExp(schema.pattern)).test(value)) errors.push(at + ": pattern " + schema.pattern + " に一致しません: " + value);
    if (schema.format === "date" && !(/^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value + "T00:00:00Z")))) errors.push(at + ": format date が不正です: " + value);
    if (schema.format === "date-time" && !Number.isFinite(Date.parse(value))) errors.push(at + ": format date-time が不正です: " + value);
  }
  if (typeof value === "number" && schema.minimum !== undefined && value < schema.minimum) errors.push(at + ": minimum " + schema.minimum + " 未満です。");
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(at + ": minItems " + schema.minItems + " 未満です。");
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(at + ": maxItems " + schema.maxItems + " 超過です。");
    if (schema.uniqueItems && new Set(value.map((v) => JSON.stringify(v))).size !== value.length) errors.push(at + ": uniqueItems違反（重複あり）。");
    if (schema.items) value.forEach((item, i) => validateAgainstSchema(item, schema.items, rootSchema, at + "[" + i + "]", errors));
  }
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const key of schema.required || []) {
      if (value[key] === undefined) errors.push(at + ": 必須プロパティ " + key + " がありません（schema）。");
    }
    const props = schema.properties || {};
    for (const [key, v] of Object.entries(value)) {
      if (props[key]) validateAgainstSchema(v, props[key], rootSchema, at + "." + key, errors);
      else if (schema.additionalProperties === false) errors.push(at + ": 未定義プロパティ " + key + " は許可されません（schema）。");
    }
  }
}
function validateWithSchema(value, schema, label) {
  const errors = [];
  validateAgainstSchema(value, schema, schema, label, errors);
  return errors;
}

let cachedSchemas = null;
function loadSchemas(schemaDir) {
  if (!schemaDir && cachedSchemas) return cachedSchemas;
  const dir = schemaDir || path.join(__dirname, "..", "schemas");
  const read = (name) => {
    const file = path.join(dir, name);
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
  };
  const schemas = {
    card: read("ss_first_story_card.schema.json"),
    episode: read("ss_first_episode.schema.json"),
    ledger: read("ss_first_fact_ledger.schema.json"),
    state: read("ss_first_state.schema.json")
  };
  if (!schemaDir) cachedSchemas = schemas;
  return schemas;
}

module.exports = { validateWithSchema, loadSchemas };
