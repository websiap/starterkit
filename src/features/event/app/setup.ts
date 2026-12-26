// The setup checklist of an event (SPEC: "Event dashboard"), shared by the dashboard and the publish check.
import type { EventDetail } from '../contract'

export type SetupStep = {
  id: string
  title: string
  /** Shown while the step is open; `done` text once it is complete. */
  todo: string
  done: string
  complete: boolean
  /** Publishing without it leaves an event nobody can book. */
  blocking: boolean
  /** Where its action button goes, relative to the event, and the button's label. */
  path: string
  action: string
}

/** "2 jenis tiket · 1 produk". */
export const ticketCounts = (event: Pick<EventDetail, 'ticket_count' | 'product_count'>) =>
  [event.ticket_count > 0 && `${event.ticket_count} jenis tiket`, event.product_count > 0 && `${event.product_count} produk`].filter(Boolean).join(' · ') || 'Belum ada tiket'

export function setupSteps(event: EventDetail): SetupStep[] {
  const steps: SetupStep[] = [{
    id: 'tickets', title: 'Tambah tiket', todo: 'Atur tiket yang dijual dan harganya.',
    done: ticketCounts(event), complete: event.ticket_count + event.product_count > 0, blocking: true, path: 'tiket', action: 'Tambah tiket',
  }]
  if (event.kind === 'recurring') steps.push({
    id: 'schedule', title: 'Atur jadwal', todo: 'Tambahkan tanggal dan jam untuk acara berulang ini.',
    done: `${event.date_count} jadwal`, complete: event.date_count > 0, blocking: true, path: 'jadwal', action: event.date_count ? 'Kelola jadwal' : 'Atur jadwal',
  })
  const located = event.location_type === 'online' ? event.online_url !== '' : event.venue_name !== ''
  steps.push({
    id: 'details', title: 'Lengkapi detail', todo: 'Tambahkan deskripsi dan lokasi agar peserta tahu apa yang menanti.',
    done: 'Deskripsi dan lokasi sudah diisi', complete: event.description !== '' && located, blocking: false, path: 'pengaturan', action: 'Lengkapi detail',
  })
  steps.push({
    id: 'design', title: 'Atur halaman', todo: 'Pasang sampul agar halaman acara menarik dan tautannya tampil dengan gambar.',
    done: 'Sampul sudah dipasang', complete: event.cover_key !== null, blocking: false, path: 'desain', action: 'Atur halaman',
  })
  if (event.has_paid_tickets) {
    const ready = (event.settings.duitku && event.duitku_ready) || event.settings.transfer
    steps.push({
      id: 'payment', title: 'Siapkan pembayaran', todo: event.settings.duitku && !event.duitku_ready ? 'Ada tiket berbayar. Isi kredensial Duitku, atau buka transfer manual untuk acara ini.' : 'Ada tiket berbayar. Pilih cara pembeli membayar.',
      done: [event.settings.duitku && event.duitku_ready && 'Duitku', event.settings.transfer && 'Transfer manual'].filter(Boolean).join(' dan '),
      complete: ready, blocking: true, path: 'pengaturan#pembayaran', action: 'Atur pembayaran',
    })
  }
  steps.push({
    id: 'publish', title: 'Publikasikan', todo: 'Tampilkan acara agar orang bisa membeli tiket.',
    done: 'Acara sudah tayang', complete: event.status === 'live', blocking: false, path: '', action: 'Publikasikan',
  })
  return steps
}

/** What stops people from booking if the event went live now. */
export const publishIssues = (event: EventDetail) => setupSteps(event).filter((step) => step.blocking && !step.complete)
