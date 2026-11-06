import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const srcDir = resolve(process.cwd(), 'src')

describe('sdk layers', () => {
  it('keeps Sdk.ts free of vue', () => {
    const source = readFileSync(resolve(srcDir, 'sdk/Sdk.ts'), 'utf8')
    expect(source).not.toMatch(/from ['"]vue['"]/)
    expect(source).not.toMatch(/from ['"]vue-router['"]/)
    expect(source).not.toMatch(/from ['"]pinia['"]/)
  })

  it('keeps AppSettings free of vue', () => {
    const source = readFileSync(resolve(srcDir, 'settings/AppSettings.ts'), 'utf8')
    expect(source).not.toMatch(/from ['"]vue['"]/)
    expect(source).not.toMatch(/from ['"]pinia['"]/)
  })
})
