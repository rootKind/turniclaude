'use client'

// «AGGIUNGI A CALENDAR» (richiesta 02/12/2026).
//
// PERCHÉ DUE STRADE E NON UNA:
//  - APPLE: il link `webcal://` fa ABBONARE iOS Calendar, che aggiorna da solo
//    (~1 h, configurabile) e — a differenza di Google — tiene gli avvisi
//    scritti nell'evento (VALARM). Quindi su iPhone la sveglia arriva.
//  - GOOGLE: gli abbonamenti «da URL» IGNORANO gli avvisi e si aggiornano ogni
//    12–24 h, e dalle app Android/iOS non si possono nemmeno aggiungere (solo
//    dal sito). L'unico modo per avere la sveglia su Android è IMPORTARE il
//    file .ics (l'import tiene gli avvisi): è quello che fa il pulsante
//    principale. Il link di abbonamento resta, in secondo piano, per chi lo
//    aggiunge dal computer e si accontenta degli eventi.
import { useEffect, useMemo, useState } from 'react'
import { CalendarPlus, Check, ChevronDown, Copy, RotateCcw } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { createClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'
import {
  DEFAULT_CALENDAR_SETTINGS,
  SHIFT_KEYS,
  SHIFT_LABEL,
  type ShiftKey,
} from '@/lib/calendar/shift-events'

interface FeedRow {
  user_id: string
  token: string
  alarm_minutes: number
  shifts: string[]
  alarm_shifts: string[]
  show_course: boolean
}

interface Props {
  open: boolean
  onClose: () => void
}

const ALARM_CHOICES = [0, 15, 30, 60, 120] as const

type Platform = 'ios' | 'android' | 'desktop'

function detectPlatform(): Platform {
  if (typeof navigator === 'undefined') return 'desktop'
  const ua = navigator.userAgent
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios'
  // iPadOS si presenta come Mac: lo distingue il touch.
  if (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return 'ios'
  if (/Android/i.test(ua)) return 'android'
  return 'desktop'
}

export function CalendarSheet({ open, onClose }: Props) {
  const [feed, setFeed] = useState<FeedRow | null>(null)
  const [failed, setFailed] = useState(false)
  // Il link non sta a vista: serve a pochi (fallback del `cid`, calendari
  // terzi, revoca del token) e per gli altri è un URL di 60 caratteri in mezzo
  // ai pulsanti. Chiuso di default (richiesta 03/12/2026).
  const [linkOpen, setLinkOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [copied, setCopied] = useState(false)
  // La piattaforma si DERIVA all'apertura (niente setState dentro l'effetto:
  // sarebbe un render in cascata) e la scelta della scheda resta una preferenza.
  const platform = useMemo<Platform>(() => (open ? detectPlatform() : 'desktop'), [open])
  const [targetChoice, setTargetChoice] = useState<'google' | 'apple' | null>(null)
  const target = targetChoice ?? (platform === 'ios' ? 'apple' : 'google')

  // Il caricamento parte all'apertura, e lo stato si tocca SOLO dopo l'await:
  // un setState sincrono dentro l'effetto provoca un render in cascata.
  useEffect(() => {
    if (!open) return
    let alive = true
    loadFeed().then(row => {
      if (!alive) return
      if (row) setFeed(row)
      else setFailed(true)
    })
    return () => { alive = false }
  }, [open])

  async function patch(next: Partial<FeedRow>) {
    if (!feed) return
    const merged = { ...feed, ...next }
    setFeed(merged)
    setSaving(true)
    const supabase = createClient()
    await supabase
      .from('user_calendar_feeds')
      .update({
        alarm_minutes: merged.alarm_minutes,
        shifts: merged.shifts,
        alarm_shifts: merged.alarm_shifts,
        show_course: merged.show_course,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', merged.user_id)
    setSaving(false)
  }

  async function regenerate() {
    if (!feed) return
    if (!window.confirm('Rigenerare il link? Quello vecchio smette di funzionare e va riaggiunto al calendario.')) return
    const nextToken = crypto.randomUUID()
    setFeed({ ...feed, token: nextToken })
    const supabase = createClient()
    await supabase
      .from('user_calendar_feeds')
      .update({ token: nextToken, updated_at: new Date().toISOString() })
      .eq('user_id', feed.user_id)
  }

  const origin = typeof window === 'undefined' ? '' : window.location.origin
  const feedUrl = feed ? `${origin}/api/calendar/${feed.token}` : ''
  const webcalUrl = feedUrl.replace(/^https?:\/\//, 'webcal://')
  const downloadUrl = feed ? `${feedUrl}?download=1` : ''
  // L'unico «un tocco» che Google offre: `cid` fa aprire Calendar con la
  // richiesta di aggiungere QUEL calendario. Niente copia-incolla del link.
  const googleAddUrl = feed
    ? `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(feedUrl)}`
    : ''
  const shifts = (feed?.shifts ?? DEFAULT_CALENDAR_SETTINGS.shifts) as string[]
  const alarmShifts = (feed?.alarm_shifts ?? DEFAULT_CALENDAR_SETTINGS.alarmShifts) as string[]
  const alarm = feed?.alarm_minutes ?? DEFAULT_CALENDAR_SETTINGS.alarmMinutes

  function toggleShift(key: ShiftKey) {
    if (!feed) return
    const has = shifts.includes(key)
    const next = has ? shifts.filter(k => k !== key) : [...shifts, key]
    // Almeno un turno: un calendario vuoto non è una scelta, è un errore.
    if (next.length === 0) return
    const ordinati = SHIFT_KEYS.filter(k => next.includes(k))
    // Togliere un turno dall'importazione toglie anche la sua sveglia: non può
    // suonare un turno che non è in agenda.
    void patch({
      shifts: ordinati,
      alarm_shifts: SHIFT_KEYS.filter(k => alarmShifts.includes(k) && ordinati.includes(k)),
    })
  }

  function toggleAlarmShift(key: ShiftKey) {
    if (!feed) return
    const next = alarmShifts.includes(key)
      ? alarmShifts.filter(k => k !== key)
      : [...alarmShifts, key]
    void patch({ alarm_shifts: SHIFT_KEYS.filter(k => next.includes(k)) })
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(feedUrl)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      /* clipboard negata: il campo sotto resta selezionabile a mano */
    }
  }

  const showGoogle = platform !== 'ios' || target === 'google'
  const showApple = platform !== 'android' && (platform === 'ios' ? target === 'apple' : true)

  return (
    <Dialog open={open} onOpenChange={value => !value && onClose()}>
      <DialogContent className="max-h-[85dvh] max-w-sm overflow-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarPlus size={18} /> Aggiungi a Calendar
          </DialogTitle>
        </DialogHeader>

        <div className="-mx-4 -mb-4 max-h-[70dvh] overflow-y-auto px-4 pb-4">
          {!feed ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {failed ? 'Calendario non disponibile: riprova più tardi.' : 'Preparazione del calendario…'}
            </p>
          ) : (
            <div className="flex flex-col gap-4">
              <div>
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Turni da importare
                </p>
                <ShiftChips keys={SHIFT_KEYS} selected={shifts} onToggle={toggleShift} />
              </div>

              <div>
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Sveglia · quanto prima
                </p>
                <div className="grid grid-cols-5 gap-1">
                  {ALARM_CHOICES.map(value => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => void patch({ alarm_minutes: value })}
                      aria-pressed={alarm === value}
                      className={cn(
                        'min-h-11 rounded-xl border px-1 text-xs font-semibold transition-colors',
                        alarm === value
                          ? 'border-primary bg-primary/10 text-foreground'
                          : 'border-border bg-background text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {value === 0 ? 'No' : `${value}′`}
                    </button>
                  ))}
                </div>
                <p className="mt-2 mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Sveglia solo su
                </p>
                <ShiftChips
                  keys={SHIFT_KEYS.filter(key => shifts.includes(key))}
                  selected={alarmShifts}
                  onToggle={toggleAlarmShift}
                  disabled={alarm === 0}
                />
                <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
                  {alarm === 0
                    ? 'Anticipo «No»: nessuna sveglia, i turni entrano in agenda e basta.'
                    : alarmShifts.length === 0
                      ? 'Nessun turno scelto: il calendario è completo ma non suona niente.'
                      : `Avviso ${alarm} minuti prima, solo sui turni evidenziati qui sopra.`}
                  {saving ? ' Salvataggio…' : ''}
                </p>
              </div>

              <ToggleRow
                label="Giornate di corso"
                hint="Corsi e webinar (Sp*, SPW): 08:30–17:06, senza sveglia"
                checked={feed.show_course}
                onChange={value => void patch({ show_course: value })}
              />

              {platform === 'ios' && (
                <div className="flex gap-1 rounded-xl bg-muted/60 p-1">
                  {(['apple', 'google'] as const).map(value => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setTargetChoice(value)}
                      aria-pressed={target === value}
                      className={cn(
                        'min-h-11 flex-1 rounded-lg text-sm font-semibold transition-colors',
                        target === value
                          ? 'bg-background text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {value === 'apple' ? 'Apple Calendar' : 'Google Calendar'}
                    </button>
                  ))}
                </div>
              )}

              {showApple && (
                <section className="rounded-xl border border-border/60 p-3">
                  <p className="mb-1 text-sm font-semibold">Apple Calendar</p>
                  <p className="mb-2 text-[11px] leading-snug text-muted-foreground">
                    Abbonamento: si aggiorna da solo (~1 h) e <strong>tiene la sveglia</strong>.
                  </p>
                  <a
                    href={webcalUrl}
                    className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-3 text-sm font-semibold text-primary-foreground"
                  >
                    <CalendarPlus size={16} /> Aggiungi a Apple Calendar
                  </a>
                </section>
              )}

              {showGoogle && (
                <section className="rounded-xl border border-border/60 p-3">
                  <p className="mb-1 text-sm font-semibold">Google Calendar</p>
                  <p className="mb-2 text-[11px] leading-snug text-muted-foreground">
                    Un tocco: si apre Google Calendar e ti chiede di aggiungere il calendario. Poi si aggiorna da solo
                    (ogni 12–24 h). Le <strong>sveglie no</strong>: Google le ignora nei calendari aggiunti così.
                  </p>
                  <a
                    href={googleAddUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-3 text-sm font-semibold text-primary-foreground"
                  >
                    <CalendarPlus size={16} /> Aggiungi a Google Calendar
                  </a>
                  <p className="mt-2 text-[11px] leading-snug text-muted-foreground">
                    Se si apre l&apos;app e non succede nulla, apri lo stesso link nel browser. Vuoi anche la{' '}
                    <strong>sveglia</strong>? L&apos;app Google Calendar su Android <strong>non importa</strong> i file
                    .ics: scarica il file e aprilo con l&apos;app calendario del telefono (Samsung, Xiaomi…), oppure
                    importalo dal sito di Google Calendar con «Sito desktop» attivo.
                  </p>
                  <a
                    href={downloadUrl}
                    download
                    className="mt-2 flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border px-3 text-sm font-semibold text-foreground"
                  >
                    Scarica il file .ics (con le sveglie)
                  </a>
                </section>
              )}

              <div className="rounded-xl border border-border/60">
                <button
                  type="button"
                  onClick={() => setLinkOpen(value => !value)}
                  aria-expanded={linkOpen}
                  aria-controls="calendar-link-drawer"
                  className="flex min-h-12 w-full items-center justify-between gap-2 px-3 text-left text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
                >
                  <span>Link e revoca</span>
                  <ChevronDown
                    size={16}
                    aria-hidden="true"
                    className={cn('transition-transform', linkOpen && 'rotate-180')}
                  />
                </button>
                {linkOpen && (
                  <div id="calendar-link-drawer" className="border-t border-border/60 px-3 pb-3 pt-2">
                    <p className="mb-1.5 text-[11px] leading-snug text-muted-foreground">
                      Serve per i calendari terzi (Outlook, Thunderbird, Samsung) o se Google non apre il calendario col
                      pulsante qui sopra. È un segreto: chi ha questo link vede i tuoi turni.
                    </p>
                    <div className="flex items-center gap-1.5">
                      <input
                        readOnly
                        value={feedUrl}
                        onFocus={event => event.currentTarget.select()}
                        aria-label="Link del calendario"
                        className="min-w-0 flex-1 rounded-lg border border-border bg-muted/40 px-2 py-2 text-[11px] text-muted-foreground"
                      />
                      <button
                        type="button"
                        onClick={() => void copyLink()}
                        aria-label="Copia il link del calendario"
                        className="flex size-11 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground hover:text-foreground"
                      >
                        {copied ? <Check size={16} /> : <Copy size={16} />}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => void regenerate()}
                      className="mt-2 flex min-h-11 items-center gap-2 text-xs font-medium text-muted-foreground hover:text-foreground"
                    >
                      <RotateCcw size={14} /> Rigenera il link (invalida quello vecchio)
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Riga del feed dell'utente, creata al primo utilizzo.
 *
 * Sta FUORI dal componente perché non tocca nessuno stato React: la policy RLS
 * consente l'insert della PROPRIA riga, e il token lo genera il database.
 */
async function loadFeed(): Promise<FeedRow | null> {
  const supabase = createClient()
  const { data: auth } = await supabase.auth.getUser()
  const userId = auth.user?.id
  if (!userId) return null

  const columns = 'user_id, token, alarm_minutes, shifts, alarm_shifts, show_course'
  const { data } = await supabase
    .from('user_calendar_feeds')
    .select(columns)
    .eq('user_id', userId)
    .maybeSingle()
  if (data) return data as FeedRow

  const { data: created } = await supabase
    .from('user_calendar_feeds')
    .insert({ user_id: userId })
    .select(columns)
    .maybeSingle()
  return (created as FeedRow | null) ?? null
}

/** Fila di turni selezionabili: la usano sia l'importazione sia la sveglia. */
function ShiftChips({
  keys,
  selected,
  onToggle,
  disabled = false,
}: {
  keys: ShiftKey[]
  selected: string[]
  onToggle: (key: ShiftKey) => void
  disabled?: boolean
}) {
  return (
    <div className="grid grid-cols-3 gap-1">
      {keys.map(key => {
        const active = selected.includes(key)
        return (
          <button
            key={key}
            type="button"
            disabled={disabled}
            onClick={() => onToggle(key)}
            aria-pressed={active}
            className={cn(
              'min-h-11 rounded-xl border px-2 text-sm font-medium transition-colors disabled:opacity-40',
              active
                ? 'border-primary bg-primary/10 text-foreground'
                : 'border-border bg-background text-muted-foreground hover:text-foreground',
            )}
          >
            {SHIFT_LABEL[key]}
          </button>
        )
      })}
    </div>
  )
}

function ToggleRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string
  hint: string
  checked: boolean
  onChange: (value: boolean) => void
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      aria-pressed={checked}
      className={cn(
        'flex min-h-12 items-center justify-between gap-3 rounded-xl border px-3 text-left transition-colors',
        checked ? 'border-primary bg-primary/5' : 'border-border',
      )}
    >
      <span className="min-w-0">
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-[11px] leading-snug text-muted-foreground">{hint}</span>
      </span>
      <span
        aria-hidden="true"
        className={cn(
          'relative h-6 w-10 shrink-0 rounded-full transition-colors',
          checked ? 'bg-primary' : 'bg-muted-foreground/30',
        )}
      >
        <span
          className={cn(
            'absolute top-0.5 size-5 rounded-full bg-background transition-all',
            checked ? 'left-[1.125rem]' : 'left-0.5',
          )}
        />
      </span>
    </button>
  )
}
