/** @jsxImportSource react */
import { useEffect, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { Label } from '@/ui/components/label'

interface Props {
  apiKey?: string | null
  onSelect: (place: { name: string; reviewUrl: string; address?: string }) => void
}

declare global {
  interface Window {
    __googleMapsLoading?: boolean
    __gmapsReady?: () => void
    google?: {
      maps?: {
        importLibrary?: (library: string) => Promise<{
          PlaceAutocompleteElement?: new (options?: { includedRegionCodes?: string[] }) => HTMLElement & {
            addEventListener: (event: string, callback: (e: { placePrediction?: { toPlace: () => { fetchFields: (opts: { fields: string[] }) => Promise<void>; id?: string; displayName?: string; formattedAddress?: string } } }) => void) => void
          }
        }>
      }
    }
  }
}

export function PlacesAutocomplete({ apiKey, onSelect }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [hint, setHint] = useState<string>('Pilih dari saran Google Maps agar nama dan link ulasan otomatis terisi.')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!apiKey) {
      setHint('Fitur pencarian Maps otomatis belum diaktifkan (GOOGLE_MAPS_API_KEY belum diset di server). Anda dapat mengisi nama dan link ulasan secara manual di bawah.')
      return
    }

    let unmounted = false
    setLoading(true)

    function loadScript(cb: () => void) {
      if (window.google?.maps?.importLibrary) return cb()
      if (window.__googleMapsLoading) {
        window.addEventListener('google-maps-loaded', cb, { once: true })
        return
      }
      window.__googleMapsLoading = true
      const cbName = '__gmapsReady'
      window[cbName] = () => {
        delete window[cbName]
        window.__googleMapsLoading = false
        window.dispatchEvent(new Event('google-maps-loaded'))
        cb()
      }
      const script = document.createElement('script')
      script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey!)}&loading=async&v=weekly&callback=${cbName}`
      script.async = true
      script.onerror = () => {
        if (!unmounted) {
          setLoading(false)
          setHint('Gagal memuat Google Maps API. Silakan isi form nama dan link secara manual.')
        }
      }
      document.head.appendChild(script)
    }

    loadScript(async () => {
      if (unmounted) return
      setLoading(false)
      if (!containerRef.current || !window.google?.maps?.importLibrary) return

      try {
        const { PlaceAutocompleteElement } = await window.google.maps.importLibrary('places')
        if (!PlaceAutocompleteElement) return
        const autocomplete = new PlaceAutocompleteElement({ includedRegionCodes: ['id'] })
        containerRef.current.innerHTML = ''
        containerRef.current.appendChild(autocomplete)

        autocomplete.addEventListener('gmp-select', async (event: unknown) => {
          try {
            if (!event || typeof event !== 'object' || !('placePrediction' in event)) return
            const prediction = (event as { placePrediction?: { toPlace?: () => unknown } }).placePrediction
            if (!prediction || typeof prediction.toPlace !== 'function') return
            const place = prediction.toPlace() as {
              fetchFields: (opts: { fields: string[] }) => Promise<void>
              id?: string
              displayName?: string
              formattedAddress?: string
            }
            await place.fetchFields({ fields: ['displayName', 'formattedAddress', 'id'] })
            const reviewUrl = `https://search.google.com/local/writereview?placeid=${place.id}`
            const name = place.displayName || ''
            const address = place.formattedAddress || ''

            setHint(`✓ Terhubung ke ${name} (${address})`)
            onSelect({ name, reviewUrl, address })
          } catch (err) {
            console.error('Fetch place fields failed:', err)
          }
        })

        autocomplete.addEventListener('gmp-error', () => {
          setHint('Pencarian Maps gagal. Silakan isi form nama dan link review secara manual.')
        })
      } catch (err) {
        console.error('Init PlaceAutocompleteElement failed:', err)
        setHint('Widget pencarian Maps tidak dapat diinisialisasi. Silakan isi form manual.')
      }
    })

    return () => {
      unmounted = true
    }
  }, [apiKey])

  return (
    <div className="space-y-2 rounded-xl border border-primary/20 bg-primary/5 p-4">
      <div className="flex items-center justify-between">
        <Label className="flex items-center gap-1.5 font-semibold text-primary">
          <Search className="size-4" /> Cari Lokasi Bisnis di Google Maps
        </Label>
        {loading && <span className="text-xs text-muted-foreground animate-pulse">Memuat Maps…</span>}
      </div>

      <div ref={containerRef} className="min-h-[44px]">
        {!apiKey && (
          <div className="text-xs text-muted-foreground italic">
            Pencarian otomatis tidak aktif (tanpa API key). Gunakan input manual di bawah.
          </div>
        )}
      </div>

      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  )
}
