/** @jsxImportSource react */
import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertCircle,
  ArrowLeft,
  Copy,
  ExternalLink,
  Loader2,
  Printer,
  Trash2,
} from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/ui/components/alert-dialog'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { request } from '@/ui/shared'
import type { Business } from '@/features/ulaslink/contract'

export default function BusinessDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const { data: business, isLoading, error: queryError } = useQuery<Business>({
    queryKey: [`/api/businesses/${id}`],
  })

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [showDelete, setShowDelete] = useState(false)

  const [name, setName] = useState('')
  const [googleReviewUrl, setGoogleReviewUrl] = useState('')
  const [whatsappContact, setWhatsappContact] = useState('')
  const [website, setWebsite] = useState('')
  const [ratingThreshold, setRatingThreshold] = useState(4)
  const [gatingEnabled, setGatingEnabled] = useState(false)

  useEffect(() => {
    if (business) {
      setName(business.name)
      setGoogleReviewUrl(business.google_review_url)
      setWhatsappContact(business.whatsapp_contact ?? '')
      setWebsite(business.website ?? '')
      setRatingThreshold(business.rating_threshold)
      setGatingEnabled(Boolean(business.gating_enabled))
    }
  }, [business])

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setSuccess(null)
    try {
      await request(`/api/businesses/${id}`, 'PUT', {
        name,
        googleReviewUrl,
        whatsappContact,
        website: website.trim() ? website.trim() : null,
        ratingThreshold,
        gatingEnabled,
      })
      await queryClient.invalidateQueries({ queryKey: [`/api/businesses/${id}`] })
      await queryClient.invalidateQueries({ queryKey: ['/api/businesses'] })
      setSuccess('Perubahan berhasil disimpan.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui bisnis.')
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete() {
    setBusy(true)
    try {
      await request(`/api/businesses/${id}`, 'DELETE')
      await queryClient.invalidateQueries({ queryKey: ['/api/businesses'] })
      navigate('/app')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus bisnis.')
      setBusy(false)
      setShowDelete(false)
    }
  }

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="size-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (queryError || !business) {
    return (
      <div className="mx-auto max-w-xl space-y-4">
        <Alert variant="destructive">
          <AlertCircle className="size-4" />
          <AlertDescription>Bisnis tidak ditemukan atau Anda tidak berwenang.</AlertDescription>
        </Alert>
        <Button onClick={() => navigate('/app')}>Kembali ke Beranda</Button>
      </div>
    )
  }

  const reviewPublicUrl = `${window.location.origin}/r/${business.slug}`
  const qrPublicUrl = business.qr_code ? `${window.location.origin}/q/${business.qr_code}` : null

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => navigate('/app')}>
            <ArrowLeft className="size-4" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">{business.name}</h1>
            <p className="text-sm text-muted-foreground">ID Bisnis: {business.id}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <a href={`/app/businesses/${business.id}/print`} target="_blank" rel="noreferrer">
              <Printer className="mr-2 size-4" /> Cetak QR
            </a>
          </Button>
        </div>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertCircle className="size-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {success && (
        <Alert>
          <AlertDescription>{success}</AlertDescription>
        </Alert>
      )}

      {/* Link shortcut card */}
      <Card>
        <CardHeader>
          <CardTitle>Link Cepat</CardTitle>
          <CardDescription>URL publik untuk pelanggan dan integrasi stiker QR.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div>
            <span className="text-xs font-semibold text-muted-foreground uppercase">Halaman Ulasan Pelanggan</span>
            <div className="flex items-center gap-2 mt-1">
              <code className="flex-1 rounded border bg-muted p-2 font-mono text-xs break-all">{reviewPublicUrl}</code>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void navigator.clipboard.writeText(reviewPublicUrl)}
              >
                <Copy className="size-3.5" />
              </Button>
              <Button variant="ghost" size="sm" asChild>
                <a href={reviewPublicUrl} target="_blank" rel="noreferrer">
                  <ExternalLink className="size-3.5" />
                </a>
              </Button>
            </div>
          </div>

          {qrPublicUrl && (
            <div>
              <span className="text-xs font-semibold text-muted-foreground uppercase">Target QR Fisik Terdaftar</span>
              <div className="flex items-center gap-2 mt-1">
                <code className="flex-1 rounded border bg-muted p-2 font-mono text-xs break-all">{qrPublicUrl}</code>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void navigator.clipboard.writeText(qrPublicUrl)}
                >
                  <Copy className="size-3.5" />
                </Button>
                <Button variant="ghost" size="sm" asChild>
                  <a href={qrPublicUrl} target="_blank" rel="noreferrer">
                    <ExternalLink className="size-3.5" />
                  </a>
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Edit Form */}
      <Card>
        <CardHeader>
          <CardTitle>Edit Pengaturan Bisnis</CardTitle>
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
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="whatsappContact">Nomor WhatsApp</Label>
              <Input
                id="whatsappContact"
                required
                value={whatsappContact}
                onChange={(e) => setWhatsappContact(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="website">Website (Opsional)</Label>
              <Input
                id="website"
                type="url"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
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

            <div className="flex items-center justify-between pt-4">
              <Button
                type="button"
                variant="destructive"
                onClick={() => setShowDelete(true)}
              >
                <Trash2 className="mr-2 size-4" /> Hapus Bisnis
              </Button>
              <Button type="submit" disabled={busy}>
                {busy && <Loader2 className="mr-2 size-4 animate-spin" />}
                Simpan Perubahan
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <AlertDialog open={showDelete} onOpenChange={setShowDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus {business.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Tindakan ini permanen. Semua data statistik scan dan stiker QR yang terhubung ke bisnis ini tidak akan bisa digunakan lagi.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleDelete()} className="bg-destructive text-destructive-foreground">
              Ya, Hapus Permanen
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
