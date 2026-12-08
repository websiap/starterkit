import { defineSettings, type ValuesOf } from '@/features/settings/define'

export const googleSetting = 'sheetapi.googleCredentials'

const declaration = defineSettings({
  sections: [{ id: 'sheetapi', title: 'SheetAPI', order: 120 }],
  settings: {
    'sheetapi.tzOffset': {
      section: 'sheetapi', type: 'number', label: 'Offset zona waktu', default: 7, min: -12, max: 14, step: 0.5,
      description: 'Selisih jam dari UTC untuk nilai DATETIME.',
    },
    [googleSetting]: { section: 'sheetapi', type: 'secret', label: 'Kredensial Google', hidden: true },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
