'use client'
import { useQuery } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import {
  getAppSettings,
  normalizzaFormsLinks,
  DEFAULTS as SETTINGS_DEFAULTS,
  type AppSettings,
} from '@/lib/queries/app-settings'
import { makeCacheKey } from '@/lib/cache'

const APP_SETTINGS_QUERY_KEY = ['app-settings'] as const
const CACHE_KEY = () => makeCacheKey('app-settings')

function getCached(): AppSettings | undefined {
  try {
    const raw = localStorage.getItem(CACHE_KEY())
    if (!raw) return undefined
    const salvate = JSON.parse(raw).data as Partial<AppSettings> | undefined
    if (!salvate) return undefined
    // Merge sui DEFAULT, non la copia così com'è: una cache scritta PRIMA che un
    // campo esistesse non ce l'ha, e chi lo usa esplode al primo render.
    // (01/12/2026: `forms_links` è arrivata col pulsante «Forms» e chi aveva la
    // cache vecchia vedeva «This page couldn't load» sulla dashboard, perché
    // `forms_links` era undefined e il dialog ne leggeva la lunghezza.)
    return {
      ...SETTINGS_DEFAULTS,
      ...salvate,
      forms_links: normalizzaFormsLinks(salvate.forms_links),
    }
  } catch { return undefined }
}

function setCached(data: AppSettings): void {
  try { localStorage.setItem(CACHE_KEY(), JSON.stringify({ data, ts: Date.now() })) } catch {}
}

/**
 * Impostazioni app cache-first (20/09/2026): localStorage come i turni
 * (use-shifts), così /turniferie e /vacanze NON mostrano più lo skeleton
 * full-page a ogni apertura mentre aspettano min_year: al primo giro di una
 * sessione si parte dai DEFAULT, poi la query risolve e l'anno si aggancia.
 * staleTime 24h: le impostazioni cambiano quasi mai; il realtime su
 * app_settings (già in publication, migration 007) copre i cambi live.
 *
 * refetchOnMount 'always' è ESSENZIALE: con initialData (cache/default) la
 * query partirebbe «fresca» e con staleTime 24h NON rifarebbe mai la fetch —
 * le pagine mostrerebbero per un'intera sessione i valori vecchi dopo un
 * cambio in admin (il realtime copre solo i cambi avvenuti mentre la pagina
 * era già aperta). Era il bug «impostazioni admin che non funzionano».
 */
export function useAppSettings(): AppSettings {
  const { data } = useQuery({
    queryKey: APP_SETTINGS_QUERY_KEY,
    queryFn: async () => {
      const data = await getAppSettings(createClient())
      setCached(data)
      return data
    },
    staleTime: 24 * 60 * 60 * 1000,
    refetchOnMount: 'always',
    initialData: () => getCached() ?? SETTINGS_DEFAULTS,
  })
  return data
}
