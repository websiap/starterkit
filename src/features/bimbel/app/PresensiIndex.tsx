/** @jsxImportSource react */
import { Skeleton } from '@/ui/components/skeleton'
import Attendance from './Attendance'
import MyAttendancePage from './MyAttendance'
import { useMe } from './me'

/** `/app/presensi`: admins see the day and the kiosks, a teacher sees their own history. */
export default function PresensiIndex() {
  const { me } = useMe()
  if (!me) return <Skeleton className="h-40 w-full" />
  return me.role === 'guru' ? <MyAttendancePage /> : <Attendance />
}
