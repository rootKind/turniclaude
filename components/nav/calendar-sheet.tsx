'use client'

// «AGGIUNGI A CALENDAR» (richiesta 02/12/2026; form a due tempi dal 03/12/2026).
//
// DUE TEMPI, UN SOLO SALVATAGGIO. Prima ogni tocco su una casella o sulla
// rotella scriveva una riga: aprire il pannello per curiosare lasciava una
// scia di UPDATE. Ora le scelte restano locali e si commettono solo con
// «Salva»; sotto il pulsante compare il calendario, cioè il pezzo che serve a
// chi ha appena deciso cosa mettere in agenda. A pannello mai configurato i tre
// turni partono spenti e le rotelle sono ferme: niente da sbloccare, niente da
// interpretare.
//
// PERCHÉ DUE STRADE E NON UNA:
//  - APPLE: il link `webcal://` fa ABBONARE iOS Calendar, che aggiorna da solo
//    (~1 h, configurabile) e — a differenza di Google — tiene gli avvisi
//    scritti nell'evento (VALARM). Quindi su iPhone la sveglia arriva.
//  - GOOGLE: gli abbonamenti «da URL» IGNORANO gli avvisi e si aggiornano ogni
//    12–24 h. Il pulsante usa il parametro `cid`, che apre Google Calendar con
//    la richiesta di aggiungere QUEL calendario: un tocco, niente link da
//    incollare. Funziona da browser: l'app Calendar per Android non sa
//    aggiungere un calendario da URL (Google: «devi usare un computer»), quindi
//    sul telefono il `cid` si limita ad aprire l'app e non conclude nulla.
//
// ANDROID: SOLO IL FILE (04/12/2026). Su Android spariscono abbonamento e
// sveglie, restano i turni da mettere nel file e — sotto, chiuso — «Link e
// revoca»: la procedura giusta (da Google Calendar sul computer, «Da URL») la
// conosce chi la cerca, e noi non la spieghiamo: il link c'è, il resto è suo.
// L'abbonamento col pulsante `cid` invece non si può proprio aggiungere
// dall'app, e le sveglie le suona l'app calendario del telefono su un file
// IMPORTATO — cioè su copie. Apple e desktop non cambiano: là `webcal://` si
// abbona e tiene i VALARM.
//
// SVELLIA PER TURNO: una colonna per MAT/POM/NOT con la casella in testa e la
// rotella dei minuti (1–60, oppure «—» = spenta). Corsi sempre dentro, riposi
// mai.
import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarPlus, Check, ChevronDown, Copy, RotateCcw } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { createClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'
import {
  SHIFT_KEYS,
  SHIFT_LABEL,
  type AlarmMinutes,
  type ShiftKey,
} from '@/lib/calendar/shift-events'

interface FeedRow {
  user_id: string
  token: string
  shifts: string[]
  alarm_m: number
  alarm_p: number
  alarm_n: number
}

interface Props {
  open: boolean
  onClose: () => void
}

const COLUMNS = 'user_id, token, shifts, alarm_m, alarm_p, alarm_n'

/** Celle della rotella: 0 = sveglia spenta, poi 1–60 minuti. */
const CELLS = Array.from({ length: 61 }, (_, index) => index)
/** Altezza di una cella della rotella, in px (coerente con `h-8`). */
const CELL = 32
/** Anticipo messo quando si spunta una casella ancora a zero. */
const DEFAULT_LEAD = 30
/** Sigla di colonna: tre nomi interi su 360 px non ci stanno. */
const SHORT_LABEL: Record<ShiftKey, string> = { M: 'MAT', P: 'POM', N: 'NOT' }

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
  const [saving, setSaving] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const [copied, setCopied] = useState(false)
  // Le scelte del form: si scrivono sul database SOLO con «Salva».
  const [draft, setDraft] = useState<{ shifts: ShiftKey[]; alarm: AlarmMinutes }>({
    shifts: [],
    alarm: { M: 0, P: 0, N: 0 },
  })
  // La parte calendario (Google/Apple) compare dopo il salvataggio: prima non
  // c'è niente da aggiungere a un calendario che non è stato ancora deciso.
  const [unlocked, setUnlocked] = useState(false)
  // Il link non sta a vista: serve a pochi (fallback del `cid`, calendari
  // terzi, revoca del token) e per gli altri è un URL di 60 caratteri in mezzo
  // ai pulsanti. Sempre chiuso a ogni apertura del pannello.
  const [linkOpen, setLinkOpen] = useState(false)
  const platform = useMemo<Platform>(() => (open ? detectPlatform() : 'desktop'), [open])
  // Su Android il pannello è un'altra cosa: turni + file, nient'altro.
  const isAndroid = platform === 'android'
  const [targetChoice, setTargetChoice] = useState<'google' | 'apple' | null>(null)
  const target = targetChoice ?? (platform === 'ios' ? 'apple' : 'google')

  useEffect(() => {
    if (!open) return
    let alive = true
    loadFeed().then(row => {
      if (!alive) return
      setLinkOpen(false)
      setSaveFailed(false)
      if (!row) {
        setFailed(true)
        return
      }
      const shifts = SHIFT_KEYS.filter(key => row.shifts.includes(key))
      setFeed(row)
      setDraft({
        shifts,
        alarm: { M: row.alarm_m, P: row.alarm_p, N: row.alarm_n },
      })
      // Righe già configurate aprono la parte calendario: il pannello non serve
      // solo a decidere, serve anche a prendere il link.
      setUnlocked(shifts.length > 0)
    })
    return () => { alive = false }
  }, [open])

  async function save() {
    if (!feed || draft.shifts.length === 0) return
    setSaving(true)
    setSaveFailed(false)
    const supabase = createClient()
    const { error } = await supabase
      .from('user_calendar_feeds')
      .update({
        shifts: SHIFT_KEYS.filter(key => draft.shifts.includes(key)),
        alarm_m: draft.alarm.M,
        alarm_p: draft.alarm.P,
        alarm_n: draft.alarm.N,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', feed.user_id)
    setSaving(false)
    if (error) {
      setSaveFailed(true)
      return
    }
    setFeed({
      ...feed,
      shifts: draft.shifts,
      alarm_m: draft.alarm.M,
      alarm_p: draft.alarm.P,
      alarm_n: draft.alarm.N,
    })
    setUnlocked(true)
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

  const selected = (key: ShiftKey) => draft.shifts.includes(key)
  const canSave = draft.shifts.length > 0 && !saving

  // «Salva» compare solo se c'è qualcosa da salvare: dopo il salvataggio
  // sparisce (la parte calendario appena comparsa è la conferma), e torna
  // appena si tocca un turno o una rotella.
  const savedShifts = SHIFT_KEYS.filter(key => (feed?.shifts ?? []).includes(key))
  const savedAlarm: AlarmMinutes = {
    M: feed?.alarm_m ?? 0,
    P: feed?.alarm_p ?? 0,
    N: feed?.alarm_n ?? 0,
  }
  const changed =
    draft.shifts.length !== savedShifts.length ||
    draft.shifts.some(key => !savedShifts.includes(key)) ||
    SHIFT_KEYS.some(key => draft.alarm[key] !== savedAlarm[key])
  const showSave = !unlocked || changed || saving || saveFailed

  function toggleShift(key: ShiftKey) {
    setDraft(current => ({
      ...current,
      shifts: current.shifts.includes(key)
        ? current.shifts.filter(item => item !== key)
        : SHIFT_KEYS.filter(item => item === key || current.shifts.includes(item)),
    }))
  }

  function setAlarm(key: ShiftKey, minutes: number) {
    const clamped = Math.min(60, Math.max(0, Math.round(minutes)))
    setDraft(current => ({ ...current, alarm: { ...current.alarm, [key]: clamped } }))
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(feedUrl)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      /* clipboard negata: il campo resta selezionabile a mano */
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
                  {isAndroid ? 'Turni da importare' : '1 · Turni da importare'}
                </p>
                <div className="grid grid-cols-3 gap-1">
                  {SHIFT_KEYS.map(key => {
                    const active = selected(key)
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => toggleShift(key)}
                        aria-pressed={active}
                        className={cn(
                          'min-h-11 rounded-xl border px-2 text-sm font-medium transition-colors',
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
              </div>

              {!isAndroid && (
              <div>
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  2 · Sveglia
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {SHIFT_KEYS.map(key => {
                    const imported = selected(key)
                    const minutes = draft.alarm[key]
                    return (
                      <div
                        key={key}
                        className={cn(
                          'flex flex-col items-center gap-1 rounded-xl border p-1.5 transition-colors',
                          !imported && 'opacity-40',
                          imported && minutes > 0 ? 'border-primary bg-primary/5' : 'border-border',
                        )}
                      >
                        <label
                          className={cn(
                            'flex w-full items-center justify-center gap-1 text-[11px] font-semibold',
                            !imported && 'cursor-not-allowed',
                          )}
                        >
                          <input
                            type="checkbox"
                            checked={minutes > 0}
                            disabled={!imported}
                            onChange={event => setAlarm(key, event.target.checked ? DEFAULT_LEAD : 0)}
                            aria-label={`Sveglia per ${SHIFT_LABEL[key]}`}
                            className="size-4 shrink-0 accent-[var(--primary)]"
                          />
                          <span aria-hidden="true">{SHORT_LABEL[key]}</span>
                        </label>
                        <MinuteWheel
                          value={minutes}
                          label={SHIFT_LABEL[key]}
                          disabled={!imported}
                          onChange={next => setAlarm(key, next)}
                        />
                      </div>
                    )
                  })}
                </div>
              </div>
              )}

              {showSave && (
                <div className="flex flex-col gap-1">
                  <button
                    type="button"
                    onClick={() => void save()}
                    disabled={!canSave}
                    className={cn(
                      'min-h-12 rounded-xl text-sm font-semibold transition-opacity',
                      canSave
                        ? 'bg-primary text-primary-foreground'
                        : 'cursor-not-allowed bg-muted text-muted-foreground',
                    )}
                  >
                    {saving ? 'Salvataggio…' : 'Salva'}
                  </button>
                  {saveFailed && (
                    <p className="text-[11px] font-medium text-destructive">
                      Non salvato: controlla la connessione e riprova.
                    </p>
                  )}
                  {draft.shifts.length === 0 && (
                    <p className="text-[11px] text-muted-foreground">Scegli almeno un turno per salvare.</p>
                  )}
                </div>
              )}

              {unlocked && (
                <div className="flex flex-col gap-4">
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

                  {isAndroid && (
                    <section className="rounded-xl border border-border/60 p-3">
                      <p className="mb-1 text-sm font-semibold">File .ics</p>
                      <p className="mb-2 text-[11px] leading-snug text-muted-foreground">
                        Scarica il file e aprilo: l&apos;app calendario del telefono ti propone i turni da
                        aggiungere. Non si aggiorna da solo: riscaricalo quando il PDF cambia.
                      </p>
                      <a
                        href={downloadUrl}
                        download
                        className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-3 text-sm font-semibold text-primary-foreground"
                      >
                        <CalendarPlus size={16} /> Scarica il file .ics
                      </a>
                    </section>
                  )}

                  {showGoogle && !isAndroid && (
                    <section className="rounded-xl border border-border/60 p-3">
                      <p className="mb-1 text-sm font-semibold">Google Calendar</p>
                      <p className="mb-2 text-[11px] leading-snug text-muted-foreground">
                        Con questo tasto aggiungi il tuo turno a Google Calendar. Si aggiornerà automaticamente con i dati del pdf
                        (ogni 12–24 h) ma <strong>non contiene le sveglie</strong>:
                        per quelle, dovrai scaricare il file sotto.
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
                        Con il file .ics avrai le sveglie configurate nel calendario, ma i turni reali del PDF non si aggiornano da soli: dovrai scaricare un nuovo file ogni volta che il pdf cambia.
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
                          Serve per i calendari terzi (Outlook, Thunderbird, Samsung) o per aggiungere
                          l&apos;abbonamento a mano da Google Calendar. È un segreto: chi ha questo link vede i tuoi turni.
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
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

/**
 * La «rotella» dei minuti: «—» (spenta) e 1–60 in colonna, tre celle visibili,
 * il valore scelto in quella di mezzo. Si scorre col dito (la scelta si salva
 * quando ci si ferma) oppure si tocca il numero.
 *
 * Verticale dentro un pannello che scorre in verticale: il gesto lo prende la
 * rotella perché è l'elemento scorrevole più interno, e `overscroll-contain`
 * impedisce che, arrivata in fondo, si porti dietro il pannello.
 */
function MinuteWheel({
  value,
  label,
  disabled,
  onChange,
}: {
  /** 0 = spenta. */
  value: number
  label: string
  disabled: boolean
  onChange: (minutes: number) => void
}) {
  const ref = useRef<HTMLDivElement | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Posiziona la rotella sul valore corrente (solo DOM, nessuno stato).
  // Il tappo iniziale vale una cella, quindi il valore `value` sta al centro
  // con `scrollTop = value × CELL`.
  useEffect(() => {
    const el = ref.current
    if (el) el.scrollTop = Math.max(0, value * CELL)
  }, [value, disabled])

  // Il timer non deve sopravvivere al pannello: altrimenti cambia il valore
  // dopo la chiusura.
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  function handleScroll() {
    const el = ref.current
    if (!el || disabled) return
    const next = Math.min(60, Math.max(0, Math.round(el.scrollTop / CELL)))
    if (next === value) return
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => onChange(next), 450)
  }

  return (
    <div className="relative w-full">
      <div
        ref={ref}
        onScroll={handleScroll}
        role="group"
        aria-label={`Minuti prima per ${label}`}
        className={cn(
          // TRE celle visibili (h-24 = 3 × h-8): il valore scelto sta in mezzo.
          'h-24 w-full snap-y snap-mandatory overflow-y-auto overscroll-contain',
          // La barra di scorrimento coprirebbe i numeri: la si toglie (resta
          // scorrevole col dito e con la rotella del mouse).
          '[scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
          disabled && 'pointer-events-none opacity-50',
        )}
      >
        {/* Tappi: senza, la prima e l'ultima cella non potrebbero mai stare al
            centro e la rotella sembrerebbe sempre «sfalsata». */}
        <span aria-hidden="true" className="block h-8" />
        {CELLS.map(minutes => (
          <button
            key={minutes}
            type="button"
            tabIndex={minutes === value ? 0 : -1}
            onClick={() => {
              if (timer.current) clearTimeout(timer.current)
              onChange(minutes)
            }}
            aria-pressed={minutes === value}
            aria-label={minutes === 0 ? 'Nessuna sveglia' : `${minutes} minuti prima`}
            className={cn(
              'flex h-8 w-full snap-center items-center justify-center text-sm tabular-nums transition-colors',
              minutes === value ? 'font-bold text-foreground' : 'text-muted-foreground/70',
            )}
          >
            {minutes === 0 ? '—' : `${minutes}′`}
          </button>
        ))}
        <span aria-hidden="true" className="block h-8" />
      </div>
      {/* La banda della cella centrale: è quello che rende leggibile la rotella
          (qual è il numero scelto) senza doverlo spiegare. */}
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute inset-x-0 top-1/2 h-8 -translate-y-1/2 rounded-md border',
          disabled ? 'border-border/60' : value > 0 ? 'border-primary/50' : 'border-border',
        )}
      />
    </div>
  )
}

/**
 * Riga del feed dell'utente, creata al primo utilizzo.
 *
 * Sta FUORI dal componente perché non tocca nessuno stato React: la policy RLS
 * consente l'insert della PROPRIA riga, e il token lo genera il database.
 *
 * `shifts: []` esplicito, non il default della colonna: una riga appena creata
 * deve voler dire «non ancora configurato» — il pannello parte così, con i
 * turni spenti — e non «tutti e tre scelti».
 */
async function loadFeed(): Promise<FeedRow | null> {
  const supabase = createClient()
  const { data: auth } = await supabase.auth.getUser()
  const userId = auth.user?.id
  if (!userId) return null

  const { data } = await supabase
    .from('user_calendar_feeds')
    .select(COLUMNS)
    .eq('user_id', userId)
    .maybeSingle()
  if (data) return data as FeedRow

  const { data: created } = await supabase
    .from('user_calendar_feeds')
    .insert({ user_id: userId, shifts: [] })
    .select(COLUMNS)
    .maybeSingle()
  return (created as FeedRow | null) ?? null
}
