import { describe, expect, it } from 'vitest'
import { authScreenText } from '@/app.config'

const starter = { setup: { title: 'Buat admin pertama', intro: 'Akun pertama menjadi admin.', submit: 'Daftar sebagai admin' }, forgotPassword: 'Lupa kata sandi? Hubungi admin.' }

describe('authScreenText', () => {
  it('keeps the starter text without authScreens', () => {
    expect(authScreenText(undefined, starter)).toEqual(starter)
  })

  it('replaces only the fields the project gives, and hides the forgotten-password line with an empty string', () => {
    expect(authScreenText({ setup: { title: 'Buat akun Anda' }, forgotPassword: '' }, starter)).toEqual({
      setup: { ...starter.setup, title: 'Buat akun Anda' },
      forgotPassword: '',
    })
  })
})
