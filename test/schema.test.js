const test = require("node:test")
const assert = require("node:assert/strict")
const { readFileSync, readdirSync } = require("node:fs")
const { join, basename } = require("node:path")

const root = join(__dirname, "..")
const examplesDir = join(root, "examples")
const schema = JSON.parse(
	readFileSync(join(root, "schema/codepact.config.schema.json"), "utf8"),
)

function validateAgainstLocalSchema(value) {
	const errors = []
	const add = (message) => errors.push(message)

	function validateType(candidate, expected, location) {
		const valid =
			expected === "object"
				? candidate !== null && typeof candidate === "object" && !Array.isArray(candidate)
				: expected === "array"
					? Array.isArray(candidate)
					: expected === "integer"
						? Number.isInteger(candidate)
						: typeof candidate === expected
			if (!valid) add(`${location} must be ${expected}`)
			return valid
	}

	function validateObject(candidate, definition, location) {
		if (!validateType(candidate, "object", location)) return

		for (const key of Object.keys(candidate)) {
			if (definition.additionalProperties === false && !definition.properties?.[key]) {
				add(`${location} has unexpected property "${key}"`)
			}
		}

		for (const [key, propertySchema] of Object.entries(definition.properties || {})) {
			if (candidate[key] === undefined) continue
			const propertyLocation = `${location}.${key}`

			if (propertySchema.type === "object") {
				validateObject(candidate[key], propertySchema, propertyLocation)
				if (propertySchema.propertyNames) {
					const pattern = new RegExp(propertySchema.propertyNames.pattern)
					for (const name of Object.keys(candidate[key] || {})) {
						if (!pattern.test(name)) add(`${propertyLocation} has invalid property name "${name}"`)
					}
				}
				if (propertySchema.additionalProperties) {
					for (const [name, item] of Object.entries(candidate[key] || {})) {
						validateArray(item, propertySchema.additionalProperties, `${propertyLocation}.${name}`)
					}
				}
			} else if (propertySchema.type === "array") {
				validateArray(candidate[key], propertySchema, propertyLocation)
			} else {
				validateType(candidate[key], propertySchema.type, propertyLocation)
			}
		}
	}

	function validateArray(candidate, definition, location) {
		if (!validateType(candidate, "array", location)) return
		if (definition.minItems !== undefined && candidate.length < definition.minItems) {
			add(`${location} must contain at least ${definition.minItems} items`)
		}
		if (definition.maxItems !== undefined && candidate.length > definition.maxItems) {
			add(`${location} must contain at most ${definition.maxItems} items`)
		}
		if (definition.uniqueItems) {
			const seen = new Set()
			for (const item of candidate) {
				const key = JSON.stringify(item)
				if (seen.has(key)) add(`${location} must contain unique items`)
				seen.add(key)
			}
		}
		if (definition.items) {
			for (const [index, item] of candidate.entries()) {
				const itemLocation = `${location}[${index}]`
				if (definition.items.enum && !definition.items.enum.includes(item)) {
					add(`${itemLocation} is not an allowed value`)
				}
				if (definition.items.type && !validateType(item, definition.items.type, itemLocation)) {
					continue
				}
				if (typeof item === "number") {
					if (definition.items.minimum !== undefined && item < definition.items.minimum) {
						add(`${itemLocation} is below the minimum`)
					}
					if (definition.items.maximum !== undefined && item > definition.items.maximum) {
						add(`${itemLocation} is above the maximum`)
					}
				}
			}
		}
	}

	validateObject(value, schema, "configuration")
	return errors
}

const exampleFiles = readdirSync(examplesDir)
	.filter((file) => file.endsWith(".json"))
	.sort()

assert.ok(exampleFiles.length > 0, "Expected at least one committed JSON example")

for (const file of exampleFiles) {
	test(`examples/${file} matches the committed JSON Schema expectation`, () => {
		const parsed = JSON.parse(readFileSync(join(examplesDir, file), "utf8"))
		const errors = validateAgainstLocalSchema(parsed)
		const isInvalidExample = basename(file).startsWith("invalid.")

		if (isInvalidExample) {
			assert.ok(errors.length > 0, "Expected the invalid example to fail schema validation")
		} else {
			assert.deepEqual(errors, [], errors.join("\n"))
		}
	})
}
