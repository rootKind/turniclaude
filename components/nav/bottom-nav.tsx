'use client'

import { useRef, useState, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import {
  ArrowLeftRight,
  Bell,
  CalendarDays,
  CalendarPlus,
  CheckCheck,
  ClipboardList,
  FileDiff,
  GitCompareArrows,
  History,
  LayoutGrid,
  Palette,
  Pencil,
  Plus,
  Settings,
  Trash2,
  Upload,
  UserCog,
  Users,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { FeedbackDialog } from '@/components/settings/feedback-dialog'
import { useNotificationHistory } from '@/hooks/use-notification-history'
import { NotificationBadge } from '@/components/ui/notification-badge'
import { PageSwitcher } from '@/components/nav/page-switcher'
import { CalendarSheet } from '@/components/nav/calendar-sheet'

interface Props {
  feedbackUnread?: number
  isAdmin?: boolean
  isManager?: boolean
}

const MANAGER_CYCLE = ['/dashboard', '/vacanze', '/turnisala', '/turniferie']

function subscribeToCompare(callback: () => void) {
  document.addEventListener('tuoturno-compare-state', callback)
  return () => document.removeEventListener('tuoturno-compare-state', callback)
}

function getCompareSnapshot() {
  return typeof window !== 'undefined' && (window as { __tuoturnoCompareActive?: boolean }).__tuoturnoCompareActive === true
}

function subscribeToHeaderTitle(callback: () => void) {
  document.addEventListener('tuoturno-header-state', callback)
  return () => document.removeEventListener('tuoturno-header-state', callback)
}

function getHeaderTitleSnapshot() {
  return typeof window !== 'undefined' ? (window as { __tuoturnoHeaderText?: string }).__tuoturnoHeaderText ?? '' : ''
}

const destinations = [
  { href: '/tuoturno', label: 'Il tuo turno', icon: CalendarDays, paths: ['/tuoturno'] },
  { href: '/dashboard', label: 'Cambi turno', icon: ArrowLeftRight, paths: ['/dashboard', '/vacanze'] },
  { href: '/turnisala', label: 'Turni sala', icon: CalendarDays, paths: ['/turnisala', '/turniferie'] },
]

export function BottomNav({ feedbackUnread = 0, isAdmin = false, isManager = false }: Props) {
  const pathname = usePathname()
  const router = useRouter()
  const [menuOpen, setMenuOpen] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [calendarOpen, setCalendarOpen] = useState(false)
  const navSwipeStart = useRef<{ x: number; y: number } | null>(null)
  const suppressNavClick = useRef(false)
  const comparing = useSyncExternalStore(subscribeToCompare, getCompareSnapshot, () => false)
  const tuoTurnoTitle = useSyncExternalStore(subscribeToHeaderTitle, getHeaderTitleSnapshot, () => '')
  const { markAllRead, clearAll, unreadCount, history } = useNotificationHistory()
  const isTuoTurno = pathname === '/tuoturno'
  const switcherGroup = pathname === '/dashboard' || pathname === '/vacanze' ? 'cambi'
    : pathname === '/turnisala' || pathname === '/turniferie' ? 'turni'
      : null
  const canManageSala = isAdmin || isManager
  const topBarVisible = pathname !== '/impostazioni' && pathname !== '/notifiche'
  const currentDestinationIndex = destinations.findIndex(destination => destination.paths.includes(pathname))

  const showComparing = isTuoTurno && comparing
  const visibleTitle = isTuoTurno ? tuoTurnoTitle : ''

  const activeDestinationHref = pathname === '/vacanze' || pathname === '/turniferie' || pathname === '/turnisala' || pathname === '/dashboard'
    ? pathname
    : null

  function runPageAction(eventName: string) {
    document.dispatchEvent(new CustomEvent(eventName))
    setMenuOpen(false)
  }

  function startNavSwipe(event: React.TouchEvent<HTMLElement>) {
    event.stopPropagation()
    const touch = event.touches[0]
    navSwipeStart.current = { x: touch.clientX, y: touch.clientY }
  }

  function finishNavSwipe(event: React.TouchEvent<HTMLElement>) {
    event.stopPropagation()
    const start = navSwipeStart.current
    navSwipeStart.current = null
    if (!start || currentDestinationIndex < 0) return
    const touch = event.changedTouches[0]
    const dx = touch.clientX - start.x
    const dy = touch.clientY - start.y
    if (Math.abs(dx) < 48 || Math.abs(dx) <= Math.abs(dy)) return
    suppressNavClick.current = true
    window.setTimeout(() => { suppressNavClick.current = false }, 500)
    const nextIndex = Math.max(0, Math.min(destinations.length - 1, currentDestinationIndex + (dx < 0 ? 1 : -1)))
    if (nextIndex === currentDestinationIndex) return
    router.push(destinations[nextIndex].href)
  }

  function cancelNavClick(event: React.MouseEvent<HTMLElement>) {
    if (!suppressNavClick.current) return
    event.preventDefault()
    event.stopPropagation()
    suppressNavClick.current = false
  }

  function renderActions() {
    if (pathname === '/dashboard') {
      return <>
        {!isManager || isAdmin ? <Action onClick={() => { router.push('/dashboard?new=1'); setMenuOpen(false) }} icon={Plus} label="Nuovo turno" /> : null}
        {isManager && !isAdmin && <Action onClick={() => { router.push(MANAGER_CYCLE[(MANAGER_CYCLE.indexOf(pathname) + 1) % MANAGER_CYCLE.length]); setMenuOpen(false) }} icon={ArrowLeftRight} label="Pagina successiva" />}
        <Action onClick={() => runPageAction('dashboard-open-forms')} icon={ClipboardList} label="Forms" primary />
      </>
    }
    if (isTuoTurno) {
      return <>
        <Action onClick={() => runPageAction(comparing ? 'tuoturno-exit-compare' : 'tuoturno-open-confronta')} icon={Users} label={comparing ? 'Il tuo turno' : 'Confronta i turni di più dipendenti'} />
        <Action onClick={() => runPageAction('tuoturno-open-personalizza')} icon={Palette} label="Personalizza colori e stile delle card" />
        <Action onClick={() => { setCalendarOpen(true); setMenuOpen(false) }} icon={CalendarPlus} label="Aggiungi a Calendar" />
      </>
    }
    if (pathname === '/notifiche') {
      return <>
        {unreadCount > 0 && <Action onClick={() => { markAllRead(); setMenuOpen(false) }} icon={CheckCheck} label="Segna tutte come lette" />}
        {history.length > 0 && <Action onClick={() => { clearAll(); setMenuOpen(false) }} icon={Trash2} label="Elimina tutte le notifiche" destructive />}
      </>
    }
    if (pathname === '/impostazioni') {
      return <Action onClick={() => { setFeedbackOpen(true); setMenuOpen(false) }} icon={Plus} label="Invia segnalazione" />
    }
    if (pathname === '/turnisala' && canManageSala) {
      return <>
        {isAdmin && <>
          <Action onClick={() => runPageAction('sala-admin-edit')} icon={Pencil} label="Modifica piantina" />
          <Action onClick={() => runPageAction('sala-admin-theodiff')} icon={GitCompareArrows} label="Teorico ≠ reale" />
          <Action onClick={() => runPageAction('sala-admin-minimi')} icon={UserCog} label="Minimi per card" />
          <Action onClick={() => { router.push('/admin/differenze'); setMenuOpen(false) }} icon={FileDiff} label="Differenze PDF" />
        </>}
        <Action onClick={() => runPageAction('sala-admin-history')} icon={History} label="Cronologia PDF" />
        <Action onClick={() => runPageAction('sala-admin-upload')} icon={Upload} label="Carica PDF" primary />
      </>
    }
    if (pathname === '/turniferie' && canManageSala) {
      return <Action onClick={() => runPageAction('ferie-admin-swap')} icon={ArrowLeftRight} label="Sposta o scambia periodi" primary />
    }
    return null
  }

  const actions = renderActions()
  const createRequestHref = (pathname === '/dashboard' && !isManager) || (isManager && !isAdmin)
    ? null
    : pathname === '/turnisala' ? '/dashboard?new=1'
      : pathname === '/vacanze' || pathname === '/turniferie' ? '/vacanze?new=1'
        : null
  const managerNextPage = isManager && !isAdmin
    ? MANAGER_CYCLE[(MANAGER_CYCLE.indexOf(pathname) + 1) % MANAGER_CYCLE.length]
    : null
  const fabLabel = pathname === '/dashboard' ? 'Azioni cambi'
    : pathname === '/vacanze' ? 'Nuova richiesta ferie'
      : pathname === '/turnisala' ? (canManageSala ? 'Azioni turni sala' : 'Nuovo turno')
        : pathname === '/turniferie' ? (canManageSala ? 'Azioni turni ferie' : 'Nuova richiesta ferie')
          : isTuoTurno ? 'Azioni turno'
            : pathname === '/notifiche' ? 'Azioni notifiche'
              : pathname === '/impostazioni' ? 'Invia segnalazione'
                : 'Azioni'

  return (
    <>
      {topBarVisible && <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-0 z-30 h-[calc(env(safe-area-inset-top,0px)_+_4rem)] bg-gradient-to-b from-background/45 via-background/15 to-transparent backdrop-blur-[3px]" />}
      {topBarVisible && <div className="fixed inset-x-4 top-[calc(env(safe-area-inset-top,0px)_+_0.75rem)] z-40 flex h-10 items-center justify-between">
        <button
          type="button"
          onClick={() => setAccountOpen(value => !value)}
          aria-label="Apri menu account e impostazioni"
          aria-expanded={accountOpen}
          className="app-liquid-surface flex size-10 shrink-0 items-center justify-center rounded-full border border-border/70 text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Settings size={19} strokeWidth={1.8} aria-hidden="true" />
        </button>
        <div className="pointer-events-none absolute left-1/2 top-0 flex h-10 max-w-[calc(100vw-7rem)] -translate-x-1/2 items-center justify-center">
          {isTuoTurno ? (
            <button
              type="button"
              onClick={() => { if (!showComparing) document.dispatchEvent(new CustomEvent('tuoturno-open-user-picker')) }}
              aria-label={showComparing ? visibleTitle || 'Confronto fra dipendenti' : 'Scegli di chi vedere i turni'}
              className="app-liquid-surface pointer-events-auto flex h-10 max-w-full items-center justify-center gap-1.5 rounded-full border border-border/70 px-3 text-sm shadow-sm"
            >
              <span className="min-w-0 truncate font-semibold">{visibleTitle || 'Il tuo turno'}</span>
              {!showComparing && <span aria-hidden="true" className="text-muted-foreground">⌄</span>}
            </button>
          ) : switcherGroup ? (
            <PageSwitcher group={switcherGroup} className="pointer-events-auto max-w-full" />
          ) : null}
        </div>
        <Link
          href="/notifiche"
          prefetch
          aria-label={unreadCount > 0 ? `${unreadCount} notifiche non lette` : 'Notifiche'}
          className="app-liquid-surface flex size-10 shrink-0 items-center justify-center rounded-full border border-border/70 text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="relative">
            <Bell size={19} strokeWidth={1.8} />
            {unreadCount > 0 && <NotificationBadge count={unreadCount} className="absolute -right-1 -top-1" />}
          </span>
        </Link>
        {accountOpen && (
          <>
            <button type="button" aria-label="Chiudi menu account" className="fixed inset-0 -z-10 cursor-default" onClick={() => setAccountOpen(false)} />
            <div className="absolute left-0 top-12 flex w-56 flex-col gap-1 rounded-2xl border border-border bg-popover p-2 text-popover-foreground shadow-xl">
              <Link href="/impostazioni" onClick={() => setAccountOpen(false)} className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm hover:bg-muted">
                <span className="relative"><Settings size={18} />{feedbackUnread > 0 && <span className="absolute -right-2 -top-2 size-2 rounded-full bg-destructive" />}</span>
                Impostazioni
              </Link>
              {isAdmin && <Link href="/admin" onClick={() => setAccountOpen(false)} className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm hover:bg-muted"><UserCog size={18} />Pannello admin</Link>}
            </div>
          </>
        )}
      </div>}

      {menuOpen && actions && (
        <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)}>
          <div
            className="absolute bottom-[calc(var(--nav-bottom)+4.75rem)] left-1/2 flex max-h-[65dvh] w-[min(22rem,calc(100vw-2rem))] -translate-x-1/2 flex-col gap-1 overflow-y-auto rounded-2xl border border-border bg-popover p-2 text-popover-foreground shadow-xl"
            onClick={event => event.stopPropagation()}
          >
            {actions}
          </div>
        </div>
      )}

      <nav
        aria-label="Navigazione principale"
        onClickCapture={cancelNavClick}
        data-page-swipe-nav
        className="fixed bottom-[var(--nav-bottom)] left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-[30rem] -translate-x-1/2 items-center gap-2"
      >
        <div
          className="app-liquid-surface relative flex min-w-0 flex-1 items-center justify-around rounded-full border border-border/70 px-1.5 py-1.5"
          onTouchStart={startNavSwipe}
          onTouchMove={event => event.stopPropagation()}
          onTouchEnd={finishNavSwipe}
          onTouchCancel={event => { event.stopPropagation(); navSwipeStart.current = null }}
        >
          <span aria-hidden="true" className="pointer-events-none absolute inset-y-1.5 left-1.5 right-1.5">
            {currentDestinationIndex >= 0 && <span className="absolute inset-y-0 left-0 block w-1/3 rounded-full bg-foreground/10 transition-transform duration-300 ease-out" style={{ transform: `translateX(${currentDestinationIndex * 100}%)` }} />}
          </span>
          {destinations.map(({ href, label, icon: Icon, paths }) => {
            const active = paths.includes(pathname)
            const target = active ? activeDestinationHref ?? href : href
            return (
              <Link
                key={href}
                href={target}
                onClick={cancelNavClick}
                prefetch
                aria-current={active ? 'page' : undefined}
                aria-label={label === 'Cambi turno' ? 'Cambi' : label}
                className={cn(
                  'relative z-10 flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-1 py-1.5 text-[10px] font-medium leading-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon size={19} strokeWidth={active ? 2.4 : 1.7} />
                <span className="max-w-full truncate">{label}</span>
              </Link>
            )
          })}
        </div>

        {actions !== null ? (
          <button
            type="button"
            aria-label={menuOpen ? 'Chiudi menu' : fabLabel}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(value => !value)}
            className={cn(
              'app-liquid-fab flex size-[3.25rem] shrink-0 items-center justify-center rounded-full border border-border/70 bg-primary text-primary-foreground transition-transform hover:scale-[1.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              menuOpen && 'rotate-45',
            )}
          >
            {menuOpen ? <X size={21} /> : <LayoutGrid size={20} />}
          </button>
        ) : createRequestHref ? (
          <Link
            href={createRequestHref}
            aria-label={fabLabel}
            className="app-liquid-fab flex size-[3.25rem] shrink-0 items-center justify-center rounded-full border border-border/70 bg-primary text-primary-foreground transition-transform hover:scale-[1.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus size={22} />
          </Link>
        ) : managerNextPage ? (
          <button
            type="button"
            aria-label={fabLabel}
            onClick={() => router.push(managerNextPage)}
            className="app-liquid-fab flex size-[3.25rem] shrink-0 items-center justify-center rounded-full border border-border/70 bg-primary text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowLeftRight size={20} />
          </button>
        ) : (
          <button type="button" aria-label={fabLabel} disabled className="app-liquid-fab flex size-[3.25rem] shrink-0 items-center justify-center rounded-full border border-border/70 bg-primary text-primary-foreground opacity-50">
            <ArrowLeftRight size={20} />
          </button>
        )}
      </nav>

      <FeedbackDialog open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
      <CalendarSheet open={calendarOpen} onClose={() => setCalendarOpen(false)} />
    </>
  )
}

function Action({
  onClick,
  icon: Icon,
  label,
  destructive = false,
  primary = false,
}: {
  onClick: () => void
  icon: React.ElementType
  label: string
  destructive?: boolean
  primary?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex min-h-11 items-center gap-3 rounded-xl px-3 text-left text-sm transition-colors hover:bg-muted',
        destructive && 'text-destructive',
        primary && 'font-semibold text-primary',
      )}
    >
      <Icon size={18} />
      {label}
    </button>
  )
}
