import { useEffect, useRef, useState, type ReactNode } from 'react'
import { MotionConfig, motion } from 'framer-motion'
import { RefreshCw } from 'lucide-react'
import { AppProvider, useApp } from '@/state/AppContext'
import {
  clearSharedParams,
  minimizeNativeApp,
  onNativeBackButton,
  onNativeShareIntent,
  readSharedText,
} from '@/lib/capacitorBridge'
import { LockScreen, OnboardingScreen } from '@/screens/AuthScreens'
import { AddFlow, AddSheet, type AddMode } from '@/screens/AddFlow'
import { DocumentViewer } from '@/screens/DocumentViewer'
import { GuardScreen } from '@/screens/GuardScreen'
import { HomeScreen } from '@/screens/HomeScreen'
import { ItemDetail } from '@/screens/ItemDetail'
import { ClaimKit } from '@/screens/ClaimKit'
import { SearchOverlay } from '@/screens/SearchOverlay'
import { VaultScreen } from '@/screens/VaultScreen'
import { SettingsScreen, type SettingsSection } from '@/screens/SettingsScreen'
import { AppearanceSettings } from '@/screens/settings/AppearanceSettings'
import { AboutSettings } from '@/screens/settings/AboutSettings'
import { AIEngine } from '@/screens/settings/AIEngine'
import { BackupRecovery } from '@/screens/settings/BackupRecovery'
import { LanguagePacks } from '@/screens/settings/LanguagePacks'
import { ProfileSecurity } from '@/screens/settings/ProfileSecurity'
import { BottomNav, type Tab } from '@/components/BottomNav'
import { LogoBadge, ToastStack, Wordmark, useMotionPreset } from '@/components/ui'

type Overlay =
  | { type: 'item'; id: string }
  | { type: 'doc'; id: string }
  | { type: 'claim'; itemId: string }
  | { type: 'search' }
  | { type: 'settings'; section: SettingsSection }
  | { type: 'add'; initial: { mode?: AddMode; sharedText?: string } }

function SplashScreen() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
      <LogoBadge size={88} />
      <Wordmark className="mt-4 text-[1.875rem]" />
      <p className="mt-6 flex items-center gap-2 text-sm text-muted">
        <RefreshCw className="h-4 w-4 animate-cw-spin" />
        <span className="sr-only">Loading CashWarden</span>
      </p>
    </div>
  )
}

function AppShell() {
  const app = useApp()
  const { ready, profiles, unlocked, appearance, isDark, activeProfile, lock } = app
  const { screen: screenTransition, reduced } = useMotionPreset()
  const [tab, setTab] = useState<Tab>('home')
  const [overlays, setOverlays] = useState<Overlay[]>([])
  const [addSheetOpen, setAddSheetOpen] = useState(false)
  const [pendingShare, setPendingShare] = useState<string | null>(null)
  const lastProfileId = useRef<string | null>(null)
  const navStateRef = useRef({ unlocked, addSheetOpen, overlaysCount: overlays.length, tab })
  navStateRef.current = { unlocked, addSheetOpen, overlaysCount: overlays.length, tab }

  const push = (overlay: Overlay) => setOverlays((prev) => [...prev, overlay])
  const pop = () => setOverlays((prev) => prev.slice(0, -1))

  // Handle Android swipe-back gesture and hardware back button
  useEffect(() => {
    let remove: () => void = () => undefined
    let alive = true
    ;(async () => {
      const off = await onNativeBackButton(() => {
        const state = navStateRef.current
        if (!state.unlocked) {
          void minimizeNativeApp()
          return
        }
        if (state.addSheetOpen) {
          setAddSheetOpen(false)
          return
        }
        if (state.overlaysCount > 0) {
          setOverlays((prev) => prev.slice(0, -1))
          return
        }
        if (state.tab !== 'home') {
          setTab('home')
          return
        }
        void minimizeNativeApp()
      })
      if (alive) {
        remove = off
      } else {
        off()
      }
    })()
    return () => {
      alive = false
      remove()
    }
  }, [])

  // Reset navigation whenever the unlocked profile changes or the app locks
  useEffect(() => {
    const currentId = activeProfile?.id ?? null
    if (currentId !== lastProfileId.current) {
      lastProfileId.current = currentId
      setOverlays([])
      setAddSheetOpen(false)
      setTab('home')
    }
  }, [activeProfile?.id])

  // Incoming share intents (web share target and Android share sheet)
  useEffect(() => {
    let removed: () => void = () => undefined
    let alive = true
    ;(async () => {
      const shared = await readSharedText()
      if (alive && shared?.text) {
        setPendingShare(shared.text)
        clearSharedParams()
      }
      const off = await onNativeShareIntent((payload) => {
        if (alive && payload.text) setPendingShare(payload.text)
      })
      removed = off
    })()
    return () => {
      alive = false
      removed()
    }
  }, [])

  useEffect(() => {
    if (unlocked && pendingShare) {
      setOverlays((prev) => [...prev, { type: 'add', initial: { mode: 'manual', sharedText: pendingShare } }])
      setPendingShare(null)
    }
  }, [unlocked, pendingShare])

  // Idle auto-lock
  useEffect(() => {
    if (!unlocked || !activeProfile) return
    const minutes = activeProfile.autoLockMinutes
    if (!minutes || minutes <= 0) return
    let last = Date.now()
    const bump = () => {
      last = Date.now()
    }
    const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'touchstart', 'wheel']
    events.forEach((ev) => window.addEventListener(ev, bump, { passive: true }))
    const elapsed = () => Date.now() - last >= minutes * 60000
    const interval = setInterval(() => {
      if (elapsed()) lock()
    }, 5000)
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && elapsed()) lock()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      events.forEach((ev) => window.removeEventListener(ev, bump))
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [unlocked, activeProfile?.id, activeProfile?.autoLockMinutes, lock])

  const openAddFlow = (initial: { mode?: AddMode; sharedText?: string }) => {
    setAddSheetOpen(false)
    push({ type: 'add', initial })
  }

  const renderOverlay = (overlay: Overlay, index: number): ReactNode => {
    switch (overlay.type) {
      case 'add':
        return <AddFlow initial={overlay.initial} onClose={pop} />
      case 'item':
        return (
          <ItemDetail
            itemId={overlay.id}
            onClose={pop}
            onOpenDoc={(id) => push({ type: 'doc', id })}
            onOpenClaim={(itemId) => push({ type: 'claim', itemId })}
          />
        )
      case 'doc':
        return <DocumentViewer docId={overlay.id} onClose={pop} />
      case 'claim':
        return <ClaimKit itemId={overlay.itemId} onClose={pop} onOpenDoc={(id) => push({ type: 'doc', id })} />
      case 'search':
        return (
          <SearchOverlay
            onClose={pop}
            onOpenItem={(id) => push({ type: 'item', id })}
            onOpenDoc={(id) => push({ type: 'doc', id })}
          />
        )
      case 'settings':
        switch (overlay.section) {
          case 'profile':
            return <ProfileSecurity onClose={pop} />
          case 'ai':
            return <AIEngine onClose={pop} />
          case 'language':
            return <LanguagePacks onClose={pop} />
          case 'backup':
            return <BackupRecovery onClose={pop} />
          case 'appearance':
            return <AppearanceSettings onClose={pop} />
          case 'about':
            return <AboutSettings onClose={pop} />
          default:
            return null
        }
      default:
        return null
    }
  }

  let content: ReactNode
  if (!ready) {
    content = <SplashScreen />
  } else if (profiles.length === 0) {
    content = <OnboardingScreen />
  } else if (!unlocked) {
    content = <LockScreen />
  } else {
    content = (
      <>
        {tab === 'home' ? (
          <HomeScreen
            onOpenItem={(id) => push({ type: 'item', id })}
            onOpenSearch={() => push({ type: 'search' })}
            onOpenGuard={() => setTab('guard')}
            onOpenProfile={() => push({ type: 'settings', section: 'profile' })}
            onScan={() => setAddSheetOpen(true)}
          />
        ) : null}
        {tab === 'vault' ? (
          <VaultScreen
            onOpenDoc={(id) => push({ type: 'doc', id })}
            onOpenSearch={() => push({ type: 'search' })}
            onAdd={() => setAddSheetOpen(true)}
          />
        ) : null}
        {tab === 'guard' ? (
          <GuardScreen
            onOpenItem={(id) => push({ type: 'item', id })}
            onOpenDoc={(id) => push({ type: 'doc', id })}
            onOpenClaim={(itemId) => push({ type: 'claim', itemId })}
            onAdd={() => setAddSheetOpen(true)}
          />
        ) : null}
        {tab === 'settings' ? <SettingsScreen onOpen={(section) => push({ type: 'settings', section })} /> : null}

        {overlays.map((overlay, index) => (
          <motion.div
            key={`${overlay.type}-${'id' in overlay ? overlay.id : 'itemId' in overlay ? overlay.itemId : 'section' in overlay ? overlay.section : index}-${index}`}
            initial={{ x: reduced ? 0 : '12%', opacity: reduced ? 1 : 0.4 }}
            animate={{ x: 0, opacity: 1 }}
            transition={screenTransition}
            className="absolute inset-0 z-40"
          >
            {renderOverlay(overlay, index)}
          </motion.div>
        ))}

        <AddSheet open={addSheetOpen} onClose={() => setAddSheetOpen(false)} onPick={(mode) => openAddFlow({ mode })} />
        <BottomNav
          tab={tab}
          onTab={(next) => {
            setOverlays([])
            setTab(next)
          }}
          onAdd={() => setAddSheetOpen(true)}
          addOpen={addSheetOpen}
        />
      </>
    )
  }

  return (
    <div
      className="app-frame"
      data-theme={isDark ? 'dark' : 'light'}
      data-accent={appearance.accent}
      data-motion={appearance.motion}
    >
      <MotionConfig reducedMotion={reduced ? 'always' : 'user'}>{content}</MotionConfig>
      <ToastStack />
    </div>
  )
}

export default function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  )
}
