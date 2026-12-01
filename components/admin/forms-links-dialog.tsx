'use client'
import { useEffect, useRef, useState } from 'react'
import { ExternalLink, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import {
  getAppSettings,
  normalizzaFormsLinks,
  updateAppSettings,
  type FormsLink,
} from '@/lib/queries/app-settings'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

/**
 * Editor del pulsante «Forms» di /dashboard (01/12/2026): l'elenco dei link che
 * il pulsante apre, ognuno con la sua didascalia. Vive in `app_settings`
 * (`forms_links`), quindi si cambia dall'admin senza toccare l'app.
 * Si salva esplicitamente: qui non c'è nessun salvataggio immediato, perché una
 * riga a metà (link incollato, didascalia non ancora scritta) non ha senso da
 * persistere.
 */
interface Riga extends FormsLink {
  /** Chiave di render: due link uguali restano due righe distinte. */
  id: number
}

export function FormsLinksDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [rows, setRows] = useState<Riga[]>([])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const nextId = useRef(1)

  useEffect(() => {
    if (!open) return
    setLoading(true)
    getAppSettings(createClient())
      .then(s => setRows(s.forms_links.map(link => ({ id: nextId.current++, ...link }))))
      .catch(err => toast.error(`Caricamento non riuscito: ${err instanceof Error ? err.message : 'errore sconosciuto'}`))
      .finally(() => setLoading(false))
  }, [open])

  function aggiorna(id: number, patch: Partial<FormsLink>) {
    setRows(prev => prev.map(r => (r.id === id ? { ...r, ...patch } : r)))
  }

  function aggiungi() {
    setRows(prev => [...prev, { id: nextId.current++, caption: '', url: '' }])
  }

  function rimuovi(id: number) {
    setRows(prev => prev.filter(r => r.id !== id))
  }

  async function salva() {
    setSaving(true)
    try {
      const links = normalizzaFormsLinks(rows)
      await updateAppSettings(createClient(), { forms_links: links })
      queryClient.invalidateQueries({ queryKey: ['app-settings'] })
      toast.success('Forms salvato')
      onClose()
    } catch (err) {
      toast.error(`Salvataggio non riuscito: ${err instanceof Error ? err.message : 'errore sconosciuto'}`)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Forms</DialogTitle>
          <DialogDescription>
            I link che apre il pulsante «Forms» in dashboard, ognuno con la sua didascalia.
            Le righe senza link vengono scartate al salvataggio.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <p className="py-2 text-sm text-muted-foreground">Caricamento…</p>
        ) : (
          <div className="flex flex-col gap-2">
            {rows.length === 0 && (
              <p className="py-1 text-sm text-muted-foreground">
                Nessun link: il pulsante aprirà un pannello vuoto.
              </p>
            )}
            {rows.map((row, index) => (
              <div key={row.id} className="rounded-xl border bg-card px-2.5 py-2 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Link {index + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => rimuovi(row.id)}
                    aria-label={`Elimina il link ${index + 1}`}
                    title="Elimina questo link"
                    className="rounded-full p-1 text-destructive transition-colors hover:bg-destructive/10"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                <label className="block">
                  <span className="mb-0.5 block text-[11px] text-muted-foreground">Didascalia</span>
                  <Input
                    value={row.caption}
                    onChange={e => aggiorna(row.id, { caption: e.target.value })}
                    placeholder="es. Richiesta congedo"
                  />
                </label>
                <label className="block">
                  <span className="mb-0.5 block text-[11px] text-muted-foreground">Link</span>
                  <Input
                    value={row.url}
                    onChange={e => aggiorna(row.id, { url: e.target.value })}
                    placeholder="https://…"
                    inputMode="url"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                  />
                </label>
              </div>
            ))}
            <Button variant="outline" className="w-full" onClick={aggiungi}>
              <Plus size={15} /> Aggiungi link
            </Button>
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>Annulla</Button>
          <Button onClick={salva} disabled={saving || loading}>
            <ExternalLink size={15} /> Salva
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
