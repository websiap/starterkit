/** @jsxImportSource react */
import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertCircle, ArrowLeft, Loader2 } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { request } from '@/ui/shared'
import { PlacesAutocomplete } from '@/features/ulaslink/app/PlacesAutocomplete'
import type { Business } from '@/features/ulaslink/contract'

export default function NewBusiness() {
  const navigate = useNavigate()
  const [apiKey, setApiKey] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [googleReviewUrl, setGoogleReviewUrl] = useState('')
  const [whatsappContact, setWhatsappContact] = useState('')
  const [website, setWebsite] = useState('')
  const [ratingThreshold, setRatingThreshold] = useState(4)
  const [gatingEnabled, setGatingEnabled] = useState(false)

  useEffect(() => {
    request<{ apiKey: string | null }>('/api/places-config')
      .then((res) => setApiKey(res.apiKey))
      .catch(() => setApiKey(null))
  }, [])

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const res = await request<Business>('/api/businesses', 'POST', {
        name,
        googleReviewUrl,
        whatsappContact,
        website: website.trim() ? website.trim() : null,
        ratingThreshold,
        gatingEnabled,
      })
      navigate(`/app/businesses/${res.id}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat bisnis.')
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={() => navigate('/app')}>
          <ArrowLeft className="size-4" />
        </Button>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Tambah Bisnis</h1>
          <p className="text-sm text-muted-foreground">Hubungkan profil Google Bisnis dan WhatsApp toko Anda.</p>
        </div>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertCircle className="size-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {/* Widget Pencarian Otomatis Maps */}
      {apiKey && <PlacesAutocomplete
        apiKey={apiKey}
        onSelect={({ name: placeName, reviewUrl }) => {
          setName(placeName)
          setGoogleReviewUrl(reviewUrl)
        }}
      />}

      <Card>
        <CardHeader>
          <CardTitle>Informasi Bisnis</CardTitle>
          <CardDescription>Periksa dan sesuaikan data profil bisnis Anda.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="name">Nama Bisnis</Label>
              <Input
                id="name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Contoh: Kopi Sore"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="googleReviewUrl">Link Google Review</Label>
              <Input
                id="googleReviewUrl"
                type="url"
                required
                value={googleReviewUrl}
                onChange={(e) => setGoogleReviewUrl(e.target.value)}
                placeholder="https://g.page/r/.../review atau https://search.google.com/local/writereview?placeid=..."
              />
              <p className="text-xs text-muted-foreground">
                {apiKey ? 'Terisi otomatis dari pencarian di atas, atau salin' : 'Salin'} link ulasan dari Profil Bisnis Google Anda.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="whatsappContact">Nomor WhatsApp</Label>
              <Input
                id="whatsappContact"
                required
                value={whatsappContact}
                onChange={(e) => setWhatsappContact(e.target.value)}
                placeholder="081234567890"
              />
              <p className="text-xs text-muted-foreground">
                Format nomor lokal atau internasional (contoh: 081234567890).
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="website">Website (Opsional)</Label>
              <Input
                id="website"
                type="url"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="https://kopisore.id"
              />
            </div>

            <div className="pt-2 border-t space-y-4">
              <div className="space-y-2">
                <Label htmlFor="threshold">Batas Minimal Rating Google (1–5)</Label>
                <Input
                  id="threshold"
                  type="number"
                  min={1}
                  max={5}
                  value={ratingThreshold}
                  onChange={(e) => setRatingThreshold(Number(e.target.value))}
                />
                <p className="text-xs text-muted-foreground">
                  Pelanggan dengan bintang di bawah ini akan diarahkan untuk memberi masukan pribadi lewat WhatsApp.
                </p>
              </div>

              <div className="rounded-lg border p-4 space-y-2 bg-muted/40">
                <div className="flex items-center gap-3">
                  <input
                    id="gating"
                    type="checkbox"
                    className="size-4 rounded border-gray-300 text-teal-600 focus:ring-teal-500"
                    checked={gatingEnabled}
                    onChange={(e) => setGatingEnabled(e.target.checked)}
                  />
                  <Label htmlFor="gating" className="font-semibold cursor-pointer">
                    Aktifkan Review Gating
                  </Label>
                </div>
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  Peringatan: Menyaring atau memblokir review negatif (review gating) berpotensi melanggar ketentuan Google Review.
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-4">
              <Button type="button" variant="outline" onClick={() => navigate('/app')}>
                Batal
              </Button>
              <Button type="submit" disabled={busy}>
                {busy && <Loader2 className="mr-2 size-4 animate-spin" />}
                Simpan Bisnis
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
