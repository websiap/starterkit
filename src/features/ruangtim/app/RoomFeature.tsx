/** @jsxImportSource react */
// A room tab whose feature comes in a later phase (docs/ruangtim/PLAN.md).
import { EmptyState } from '@/ui/page'
import type { Feature } from '../contract'
import { FEATURE_LABELS } from '../contract-tasks'
import { FEATURE_ICONS, RoomWorkspace } from './RoomWorkspace'

const WHAT: Partial<Record<Feature, string>> = {
  chat: 'Obrolan ruang dengan balasan, berkas, pesan suara, dan "Jadikan tugas".',
  posts: 'Pengumuman dengan penerima, tanda sudah dibaca, dan komentar.',
  events: 'Jadwal rapat dan acara, berulang, dengan pengingat.',
  checkins: 'Pertanyaan rutin ("Apa yang dikerjakan hari ini?") dengan jawaban tiap orang.',
  docs: 'Dokumen, folder, dan berkas ruang.',
}

export function RoomFeature({ feature }: { feature: Feature }) {
  return <RoomWorkspace>{() => <EmptyState icon={FEATURE_ICONS[feature]} title={`${FEATURE_LABELS[feature]} segera hadir`} description={WHAT[feature] ?? ''} />}</RoomWorkspace>
}
