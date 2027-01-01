/** @jsxImportSource react */
import type { ReactNode } from 'react'
import { ExternalLink } from 'lucide-react'
import { navLabel, roleLabel, you } from '@/app.config'
import { CODING_AGENT_ID, nativeClientName } from '@/features/mcp/clients'
import { claudeCodeCommand, codexCommand, codexLogin, cursorInstallLink, jsonConfig, serverName } from '@/features/mcp/snippets'
import { t } from '@/locale'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { rich } from '@/ui/rich'
import { useSiteTitle } from '@/ui/site'
import { CopyText } from './CopyText'

// Menu names are the apps' own, in English, as their documentation wrote them on 2026-12-30. Check them there before a change:
// - Claude: https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp
// - ChatGPT: https://help.openai.com/en/articles/12584461 and https://developers.openai.com/api/docs/guides/custom-mcp-server
// - Gemini: https://support.google.com/gemini/answer/17209137
// - Claude Code, Codex, Grok Build (formerly Cursor): see ../snippets.ts

type App = { id: string; label: string; /** Who can use it, when not everybody. */ note?: string; /** Takes a manual token instead of the consent page. */ token?: boolean; steps: ReactNode[] }

const menu = (name: string) => <strong className="font-medium">{name}</strong>
const link = (href: string, text: string) => <a href={href} target="_blank" rel="noreferrer" className="underline underline-offset-4">{text}</a>
/** A step with something to copy or press under its text. */
const step = (text: ReactNode, below: ReactNode) => <>{text}<div className="mt-2">{below}</div></>
const approve = () => you('Halaman persetujuan terbuka di browser. Masuk dengan akun Anda, lalu setujui.', 'Halaman persetujuan terbuka di browser. Masuk dengan akunmu, lalu setujui.')

/** For an app that registers itself: the consent page gives it a general name (clients.ts). */
const approveUnnamed = () => <>{approve()} {t('Di sana aplikasi ini disebut {name}.', { name: nativeClientName })}</>

/** The apps an account may connect now, by the preset that allows each (`clients`, see McpListing). */
function appsFor(clients: string[], url: string, name: string): App[] {
  const apps: App[] = []
  const address = <CopyText text={url} label={t('Salin alamat')} />
  if (clients.includes('claude')) apps.push({
    id: 'claude', label: 'Claude',
    note: t('Pada paket Team dan Enterprise, pemilik organisasi harus menambahkan alamat ini lebih dulu.'),
    steps: [
      rich('Buka {page} di Claude.', { page: link('https://claude.ai/customize/connectors', 'Connectors') }),
      rich('Klik {add}, lalu {custom}.', { add: menu('+ Add'), custom: menu('Add custom connector') }),
      step(rich('Tempel alamat ini, lalu klik {next}.', { next: menu('Continue') }), address),
      rich('Biarkan pilihan lain apa adanya, lalu klik {add}. Jika ada tombol {connect}, klik juga.', { add: menu('Add'), connect: menu('Connect') }),
      approve(),
    ],
  })
  if (clients.includes('chatgpt')) apps.push({
    id: 'chatgpt', label: 'ChatGPT',
    note: t('Hanya lewat ChatGPT di browser. Pada akun kantor, admin ChatGPT mungkin harus melakukannya.'),
    steps: [
      rich('Buka {page} di ChatGPT.', { page: link('https://chatgpt.com/plugins', 'Plugins') }),
      rich('Klik tombol plus, lalu {custom}.', { custom: menu('Add custom MCP server') }),
      step(rich('Isi nama, lalu tempel alamat ini di {field}. Untuk cara masuk, pilih {oauth}.', { field: menu('Server URL'), oauth: menu('OAuth') }), address),
      rich('Baca peringatannya, centang {accept}, lalu klik {create}.', { accept: menu('I understand and want to continue'), create: menu('Create as a plugin') }),
      approve(),
      t('Mulai percakapan baru, ketik @, lalu pilih nama yang tadi diisi.'),
    ],
  })
  if (clients.includes('gemini')) apps.push({
    id: 'gemini', label: 'Gemini',
    note: t('Google baru membukanya untuk akun pribadi berusia 18 tahun ke atas di Amerika Serikat, dalam bahasa Inggris.'),
    steps: [
      rich('Di komputer, buka {page}.', { page: link('https://gemini.google.com', 'gemini.google.com') }),
      rich('Klik {settings}, lalu {apps}. Jika tidak ada, klik {personal} dulu.', { settings: menu('Settings'), apps: menu('Connected Apps'), personal: menu('Personal Intelligence') }),
      step(rich('Di bagian {section}, klik {add}, lalu tempel alamat ini.', { section: menu('Custom apps'), add: menu('Add a custom app') }), address),
      rich('Klik {next}, lalu ikuti petunjuk di layar.', { next: menu('Next') }),
      approve(),
    ],
  })
  if (clients.includes(CODING_AGENT_ID)) apps.push(
    {
      id: 'claude-code', label: 'Claude Code', token: true,
      steps: [
        step(t('Buka terminal, lalu jalankan perintah ini.'), <CopyText text={claudeCodeCommand(name, url)} label={t('Salin perintah')} />),
        rich('Buka Claude Code, ketik {command}, pilih {name}, lalu masuk.', { command: <code>/mcp</code>, name: menu(name) }),
        approve(),
      ],
    },
    {
      id: 'codex', label: 'Codex', token: true,
      note: t('Sekali pasang, berlaku untuk Codex di terminal, di editor, dan di aplikasi desktop ChatGPT.'),
      steps: [
        step(t('Buka terminal, lalu jalankan perintah ini.'), <CopyText text={codexCommand(name, url)} label={t('Salin perintah')} />),
        step(t('Jika browser tidak terbuka sendiri, jalankan perintah ini.'), <CopyText text={codexLogin(name)} label={t('Salin perintah masuk')} />),
        approve(),
      ],
    },
    {
      id: 'cursor', label: t('Grok Build (dulu Cursor)'), token: true,
      steps: [
        step(t('Klik tombol ini, lalu setujui pemasangan di Grok Build.'), <Button asChild variant="outline" size="sm"><a href={cursorInstallLink(name, url)}><ExternalLink />{t('Pasang di Grok Build')}</a></Button>),
        step(rich('Jika tombol itu tidak bekerja, tempel teks ini ke file {file}.', { file: <code>~/.cursor/mcp.json</code> }), <CopyText text={jsonConfig(name, url)} label={t('Salin konfigurasi')} />),
        rich('Di Grok Build, buka {customize} dan pastikan {name} menyala. Masuk jika diminta.', { customize: menu('Customize'), name: menu(name) }),
        approveUnnamed(),
      ],
    },
    {
      id: 'other', label: t('Aplikasi lain'), token: true,
      steps: [
        t('Di aplikasi AI itu, cari pengaturan MCP, lalu tambahkan server baru.'),
        step(t('Tempel alamat ini. Jika diminta memilih jenis, pilih HTTP.'), address),
        approveUnnamed(),
      ],
    },
  )
  return apps
}

/** "Cara memasang": one tab per app the admin allows, an example to try, and what to do when it fails. */
export function InstallGuide({ clients, endpoint, onCreateToken }: {
  clients: string[]
  endpoint: string
  /** Opens the manual token dialog from the pressed button; left out when this account cannot make one. */
  onCreateToken?: (from: HTMLElement) => void
}) {
  const site = useSiteTitle()
  const apps = appsFor(clients, endpoint, serverName(site))
  if (apps.length === 0) return null
  return <Card><CardContent className="space-y-4">
    <div className="space-y-1">
      <h2 className="font-medium">{t('Cara memasang')}</h2>
      <p className="text-sm text-muted-foreground">{you('Pilih aplikasi AI yang Anda pakai. Cukup sekali untuk setiap aplikasi.', 'Pilih aplikasi AI yang kamu pakai. Cukup sekali untuk setiap aplikasi.')}</p>
    </div>
    <Tabs defaultValue={apps[0]!.id}>
      <TabsList className="h-auto w-full flex-wrap justify-start gap-1">
        {apps.map(app => <TabsTrigger key={app.id} value={app.id} className="h-8 flex-none">{app.label}</TabsTrigger>)}
      </TabsList>
      {apps.map(app => <TabsContent key={app.id} value={app.id} className="space-y-3 pt-2 text-sm">
        {app.note && <p className="text-muted-foreground">{app.note}</p>}
        <ol className="list-decimal space-y-3 pl-5 marker:text-muted-foreground">
          {app.steps.map((text, index) => <li key={index} className="pl-1">{text}</li>)}
        </ol>
        {app.token && onCreateToken && <p className="text-muted-foreground">{t('Aplikasi tidak bisa membuka halaman persetujuan?')} <Button type="button" variant="link" className="h-auto p-0 underline" onClick={event => onCreateToken(event.currentTarget)}>{t('Buat token')}</Button></p>}
      </TabsContent>)}
    </Tabs>
    <div className="space-y-2 border-t pt-4 text-sm">
      <h3 className="font-medium">{t('Coba minta ini')}</h3>
      <CopyText text={t('Buka {app}. Akun siapa yang terhubung, dan apa saja yang bisa dilakukan di sana?', { app: site })} label={t('Salin contoh permintaan')} />
    </div>
    <details className="text-sm">
      <summary className="cursor-pointer font-medium">{t('Tidak berhasil?')}</summary>
      <ul className="mt-2 list-disc space-y-2 pl-5 text-muted-foreground">
        <li>{t('Aplikasi ditolak atau tidak dikenal: minta {admin} mengizinkannya di {settings}, bagian Akses MCP.', { admin: roleLabel('admin'), settings: navLabel('/admin/settings', t('Pengaturan')) })}</li>
        <li>{t('Alamat tidak ditemukan: buka lagi halaman ini. Jika alamat MCP tidak tampil, {admin} sedang mematikan MCP.', { admin: roleLabel('admin') })}</li>
        <li>{you('Tadinya bisa, lalu berhenti: izin berakhir setelah 30 hari, setelah 7 hari tidak dipakai, saat kata sandi Anda diganti, atau saat {admin} mengubah pengaturan MCP. Hubungkan lagi dari aplikasi itu.', 'Tadinya bisa, lalu berhenti: izin berakhir setelah 30 hari, setelah 7 hari tidak dipakai, saat kata sandimu diganti, atau saat {admin} mengubah pengaturan MCP. Hubungkan lagi dari aplikasi itu.', { admin: roleLabel('admin') })}</li>
      </ul>
    </details>
  </CardContent></Card>
}
