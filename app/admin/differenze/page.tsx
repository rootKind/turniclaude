import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { PdfDiffPage } from '@/components/admin/pdf-diff-page'
import { ADMIN_ID } from '@/types/database'

/** /admin/differenze — solo admin: differenze fra due PDF dello stesso mese. */
export default async function DifferenzePage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || user.id !== ADMIN_ID) redirect('/dashboard')
  return <PdfDiffPage />
}
