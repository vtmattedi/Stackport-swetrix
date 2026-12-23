import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'

const COLLAPSED_KEY = 'shell-sidebar-collapsed'

interface ShellContextValue {
  /** Desktop sidebar shows icons only. Never true while the mobile drawer is open. */
  iconOnly: boolean
  toggleCollapsed: () => void
  mobileOpen: boolean
  openMobile: () => void
  closeMobile: () => void
  /** Element inside the sidebar where a page can render its own navigation. */
  projectSlot: HTMLElement | null
  setProjectSlot: (element: HTMLElement | null) => void
  /** Breadcrumb set by the current page, overriding the one from the path. */
  crumbs: string[] | null
  setCrumbs: (crumbs: string[] | null) => void
}

const ShellContext = createContext<ShellContextValue | null>(null)

export const ShellProvider = ({ children }: { children: React.ReactNode }) => {
  // Starts expanded and reads the saved choice after mount, so the server and
  // client render the same markup.
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [projectSlot, setProjectSlot] = useState<HTMLElement | null>(null)
  const [crumbs, setCrumbs] = useState<string[] | null>(null)

  useEffect(() => {
    if (localStorage.getItem(COLLAPSED_KEY) === 'true') setCollapsed(true)
  }, [])

  useEffect(() => {
    if (!mobileOpen) return undefined
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [mobileOpen])

  const toggleCollapsed = useCallback(() => {
    setCollapsed((previous) => {
      localStorage.setItem(COLLAPSED_KEY, String(!previous))
      return !previous
    })
  }, [])

  const value = useMemo<ShellContextValue>(
    () => ({
      iconOnly: collapsed && !mobileOpen,
      toggleCollapsed,
      mobileOpen,
      openMobile: () => setMobileOpen(true),
      closeMobile: () => setMobileOpen(false),
      projectSlot,
      setProjectSlot,
      crumbs,
      setCrumbs,
    }),
    [collapsed, mobileOpen, toggleCollapsed, projectSlot, crumbs],
  )

  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>
}

/** Returns null outside the app shell, such as embedded views. */
export const useShell = () => useContext(ShellContext)

/** Sets the topbar breadcrumb while the calling page is mounted. */
export const useShellCrumbs = (crumbs: string[]) => {
  const shell = useShell()
  const setCrumbs = shell?.setCrumbs
  const key = crumbs.join('\u0000')

  useEffect(() => {
    setCrumbs?.(key ? key.split('\u0000') : null)
    return () => setCrumbs?.(null)
  }, [key, setCrumbs])
}
