'use client'
import { useEffect, useState, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { ShiftList } from '@/components/shifts/shift-list'
import { ShiftDialog } from '@/components/shifts/shift-dialog'
import { useCurrentUser } from '@/hooks/use-current-user'
import { usePush } from '@/hooks/use-push'
import { isAdmin, isManager } from '@/types/database'
import { ClipboardList, ExternalLink } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { PageHeader } from '@/components/nav/page-header'
import { useAppSettings } from '@/hooks/use-app-settings'

function DashboardContent() {
  const router = useRouter()
  const searchParams = useSearchParams()

  const [dialogOpen, setDialogOpen] = useState(false)
  const [formsOpen, setFormsOpen] = useState(false)
  const [viewSecondary, setViewSecondary] = useState(false)
  const [highlightShiftId, setHighlightShiftId] = useState<number | undefined>(() => {
    const p = searchParams.get('shift')
    return p ? Number(p) : undefined
  })

  const { profile } = useCurrentUser()
  const { registerServiceWorker } = usePush()
  // Il contenuto del pulsante «Forms» (link + didascalie) vive in app_settings:
  // si cambia dal pannello admin, senza toccare l'app.
  const { forms_links: formsLinks } = useAppSettings()

  const adminUser = profile ? isAdmin(profile.id) : false
  const managerUser = profile ? isManager(profile) : false
  const canToggleCategory = adminUser || managerUser

  useEffect(() => {
    registerServiceWorker()
  }, [registerServiceWorker])

  useEffect(() => {
    if (searchParams.get('new') === '1' && !managerUser) {
      setDialogOpen(true)
      router.replace('/dashboard')
    }
  }, [searchParams, router, managerUser])

  // Clear highlight after 4s and clean URL
  useEffect(() => {
    if (!highlightShiftId) return
    const t = setTimeout(() => {
      setHighlightShiftId(undefined)
      const params = new URLSearchParams(searchParams.toString())
      params.delete('shift')
      router.replace(params.size > 0 ? `/dashboard?${params.toString()}` : '/dashboard')
    }, 4000)
    return () => clearTimeout(t)
  }, [highlightShiftId, router, searchParams])

  useEffect(() => {
    const openForms = () => setFormsOpen(true)
    document.addEventListener('dashboard-open-forms', openForms)
    return () => document.removeEventListener('dashboard-open-forms', openForms)
  }, [])

  // Track app access once per session
  useEffect(() => {
    if (!profile?.id) return
    if (sessionStorage.getItem('access-tracked')) return
    sessionStorage.setItem('access-tracked', '1')
    fetch('/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event_type: 'access' }),
    }).catch(() => {})
  }, [profile?.id])

  const effectiveIsSecondary = canToggleCategory ? viewSecondary : (profile?.is_secondary ?? false)
  const viewerIsDcoPlus = profile?.is_dco_plus ?? false

  return (
    <main className="max-w-lg mx-auto px-4 pt-6 pb-4">
      <PageHeader group="cambi" className="mb-0" />
      <div className="flex items-center justify-between mb-4 pr-12 gap-y-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          {profile && canToggleCategory && (
            <button
              onClick={() => setViewSecondary(v => !v)}
              className="text-xs font-medium px-2 py-0.5 rounded-full border border-current text-primary hover:bg-primary/10 transition-colors"
            >
              {viewSecondary ? 'DCO' : 'Noni'}
            </button>
          )}
        </div>
      </div>

      <ShiftList
        isSecondary={effectiveIsSecondary}
        isDcoPlus={viewerIsDcoPlus}
        highlightShiftId={highlightShiftId}
      />

      <ShiftDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        isSecondary={effectiveIsSecondary}
        isDcoPlus={viewerIsDcoPlus}
      />

      <Dialog open={formsOpen} onOpenChange={v => !v && setFormsOpen(false)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ClipboardList size={16} /> Forms
            </DialogTitle>
            <DialogDescription>
              Qui troverai i forms della segreteria della sala. Congedi, stanzette ed eventuali.
            </DialogDescription>
          </DialogHeader>
          {/* Riga vuota fra descrizione e moduli (01/12/2026). */}
          <div className="h-2" aria-hidden="true" />
          {formsLinks.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nessun modulo configurato: un admin può aggiungerne dal pannello.
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {formsLinks.map((link, index) => (
                <a
                  key={`${link.url}-${index}`}
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-11 items-center gap-2 rounded-xl border border-border px-3 py-2 text-sm font-medium transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ExternalLink size={15} className="shrink-0 text-muted-foreground" />
                  <span className="min-w-0 break-words">{link.caption || link.url}</span>
                </a>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </main>
  )
}

export default function DashboardPage() {
  return (
    <Suspense>
      <DashboardContent />
    </Suspense>
  )
}
