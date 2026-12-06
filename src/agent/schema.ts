// Checks tool arguments against the JSON schema each tool declares, before the tool runs.
// Covers what Amber's tool schemas use: type (object, string, number, integer, boolean, array),
// properties, required, enum and items. Extra properties are allowed. Numbers and true/false sent
// as text are accepted, because models sometimes quote them.

type Schema = {
  type?: string
  properties?: Record<string, Schema>
  required?: string[]
  enum?: unknown[]
  items?: Schema
}

const isNumber = (v: unknown): boolean => (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)))

/** Problems found, as short sentences the model can act on. Empty when the value fits. */
export function validate(value: unknown, schema: Schema, path = 'arguments'): string[] {
  const errors: string[] = []
  switch (schema.type) {
    case 'object': {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) return [`${path} must be an object`]
      const record = value as Record<string, unknown>
      for (const key of schema.required ?? []) {
        if (record[key] === undefined || record[key] === null || record[key] === '') errors.push(`${path}.${key} is required`)
      }
      for (const [key, sub] of Object.entries(schema.properties ?? {})) {
        if (record[key] !== undefined && record[key] !== null) errors.push(...validate(record[key], sub, `${path}.${key}`))
      }
      break
    }
    case 'array':
      if (!Array.isArray(value)) return [`${path} must be a list`]
      if (schema.items) value.forEach((item, i) => errors.push(...validate(item, schema.items!, `${path}[${i}]`)))
      break
    case 'string':
      if (typeof value !== 'string') errors.push(`${path} must be text`)
      break
    case 'number':
      if (!isNumber(value)) errors.push(`${path} must be a number`)
      break
    case 'integer':
      if (!isNumber(value) || !Number.isInteger(Number(value))) errors.push(`${path} must be a whole number`)
      break
    case 'boolean':
      if (typeof value !== 'boolean' && value !== 'true' && value !== 'false') errors.push(`${path} must be true or false`)
      break
  }
  if (schema.enum && !schema.enum.includes(value)) errors.push(`${path} must be one of: ${schema.enum.join(', ')}`)
  return errors
}
