/** @jsxImportSource react */
import { Link } from 'react-router-dom'

export default function Missing() {
  return <div className="empty-state"><p className="eyebrow">404 / TIDAK DITEMUKAN</p><h1>Halaman tidak ditemukan.</h1><p>Konten mungkin sudah dihapus atau alamatnya tidak benar.</p><Link className="button" to="/admin">Kembali ke dashboard</Link></div>
}

