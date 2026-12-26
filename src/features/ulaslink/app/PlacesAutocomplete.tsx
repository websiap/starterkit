/** @jsxImportSource react */
import { useEffect, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { Label } from '@/ui/components/label'

interface Props {
  apiKey: string
  onSelect: (place: { name: string; reviewUrl: string; address?: string }) => void
}

declare global {
  interface Window {
    __googleMapsLoading?: boolean
    __gmapsReady?: () => void
    /** Google calls it when it refuses the key. */
    gm_authFailure?: () => void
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

const MANUAL = 'Isi nama dan link ulasan sendiri di bawah.'

/** The Google Maps search box. Shown only with a key; the form under it works without this. */
export function PlacesAutocomplete({ apiKey, onSelect }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [hint, setHint] = useState<string>('Pilih dari saran Google Maps agar nama dan link ulasan otomatis terisi.')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    let unmounted = false
    setLoading(true)
    window.gm_authFailure = () => {
      setLoading(false)
      setHint(`Google menolak kunci Google Maps situs ini. ${MANUAL}`)
    }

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
      script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&loading=async&v=weekly&callback=${cbName}`
      script.async = true
      script.onerror = () => {
        // Forget the failed script, so opening the page again tries once more.
        window.__googleMapsLoading = false
        script.remove()
        if (!unmounted) {
          setLoading(false)
          setHint(`Google Maps tidak bisa dibuka. ${MANUAL}`)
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
            setHint(`Data usaha itu tidak bisa diambil dari Google Maps. ${MANUAL}`)
          }
        })

        autocomplete.addEventListener('gmp-error', () => {
          setHint(`Pencarian Google Maps gagal. ${MANUAL}`)
        })
      } catch (err) {
        console.error('Init PlaceAutocompleteElement failed:', err)
        setHint(`Pencarian Google Maps tidak bisa ditampilkan. ${MANUAL}`)
      }
    })

    return () => {
      unmounted = true
      delete window.gm_authFailure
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

      <div ref={containerRef} className="min-h-[44px]" />

      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  )
}
