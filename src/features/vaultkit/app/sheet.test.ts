import { describe, expect, it } from 'vitest'
import { emergencySheetHtml } from './sheet'

describe('emergency sheet', () => {
  it('holds the email and server URL, escaped, and a blank line for the password', () => {
    const html = emergencySheetHtml('a<b>@example.test', 'https://vault.example.test', 'Brankas & Co')
    expect(html).toContain('a&#60;b&#62;@example.test')
    expect(html).toContain('https://vault.example.test')
    expect(html).toContain('Brankas &#38; Co')
    expect(html).not.toContain('<b>')
    expect(html).toContain('class="line"')
  })
})
