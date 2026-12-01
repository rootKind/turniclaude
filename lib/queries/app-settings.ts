import type { SupabaseClient } from '@supabase/supabase-js'
import type { NotifOverrides } from '@/lib/notification-templates'

/** Un link del pulsante «Forms» di /dashboard, con la sua didascalia. */
export interface FormsLink {
  /** Didascalia mostrata al posto del link (es. «Richiesta congedo»). */
  caption: string
  url: string
}

export interface AppSettings {
  min_year_turniferie: number
  min_year_vacanze: number
  shift_swap_limit_enabled: boolean
  max_shift_swap_days: number
  hide_shifts_beyond_limit: boolean
  /** Override dei testi push (chiave template → {title, body}); null = default. */
  notif_template_overrides: NotifOverrides | null
  /** Contenuto del pulsante «Forms» di /dashboard (migration 041), editabile da admin. */
  forms_links: FormsLink[]
}

/**
 * Contenuto di partenza del pulsante «Forms»: lo stesso che la migration 041
 * scrive nella colonna, così prima del deploy (o su un DB senza la colonna) il
 * pulsante continua a portare al modulo di richiesta congedo.
 */
export const FORMS_LINKS_DEFAULT: FormsLink[] = [
  { caption: 'Richiesta congedo', url: 'https://forms.office.com/e/aQWL0B86kC' },
]

// Esportati anche per l'hook client (use-app-settings): il primo giro di una
// sessione senza cache parte da qui invece di mostrare skeleton.
export const DEFAULTS: AppSettings = {
  min_year_turniferie: 2026,
  min_year_vacanze: 2026,
  shift_swap_limit_enabled: false,
  max_shift_swap_days: 90,
  hide_shifts_beyond_limit: false,
  notif_template_overrides: null,
  forms_links: FORMS_LINKS_DEFAULT,
}

/**
 * Normalizza il jsonb delle didascalie: scarta le righe senza link (una riga
 * mezza compilata non deve diventare un link vuoto) e aggiunge `https://` a chi
 * incolla il solo dominio, che senza schema finirebbe relativo alla PWA.
 * Un valore che non è una lista (colonna assente/null) vale come default.
 */
export function normalizzaFormsLinks(value: unknown): FormsLink[] {
  if (!Array.isArray(value)) return FORMS_LINKS_DEFAULT
  return value.flatMap(item => {
    if (!item || typeof item !== 'object') return []
    const { caption, url } = item as Partial<FormsLink>
    const link = typeof url === 'string' ? url.trim() : ''
    if (!link) return []
    return [{
      caption: typeof caption === 'string' ? caption.trim() : '',
      url: /^https?:\/\//i.test(link) ? link : `https://${link}`,
    }]
  })
}

export async function getAppSettings(supabase: SupabaseClient): Promise<AppSettings> {
  // select('*') + merge sui DEFAULTS invece dell'elenco di colonne: se una
  // colonna nuova arriva col codice ma non ancora col DB (migration applicata
  // dopo), quella cade sul default e le ALTRE impostazioni restano buone —
  // con l'elenco esplicito la select fallirebbe e si perderebbe tutto.
  const { data } = await supabase.from('app_settings').select('*').single()
  if (!data) return DEFAULTS
  const riga = { ...DEFAULTS, ...data } as AppSettings
  return { ...riga, forms_links: normalizzaFormsLinks(riga.forms_links) }
}

/** Solo gli override dei testi push (serve ai route server-side). */
export async function fetchNotifOverrides(
  supabase: SupabaseClient,
): Promise<NotifOverrides> {
  const { data } = await supabase
    .from('app_settings')
    .select('notif_template_overrides')
    .single()
  return (data?.notif_template_overrides as NotifOverrides | null) ?? {}
}

export async function updateAppSettings(supabase: SupabaseClient, patch: Partial<AppSettings>) {
  const { error } = await supabase.from('app_settings').update(patch).eq('id', true)
  // RLS (policy «admin can update app_settings»): senza questo check un
  // salvataggio fallito tornerebbe silenzioso e l'admin non se ne accorgerebbe.
  if (error) throw new Error(error.message)
}
