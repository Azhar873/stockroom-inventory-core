import { useEffect, useState, type FormEvent } from 'react'
import {
  ApiError,
  getDatabaseStatus,
  getProfile,
  login,
  logout,
  register,
  type DatabaseStatus,
  type Organisation,
  type WorkspacePage,
  type WorkspaceSession,
} from './lib/api'
import WorkspaceModules from './WorkspaceModules'
import InventoryModules from './InventoryModules'
import './App.css'

const SESSION_KEY = 'stockroom.session'

type AuthMode = 'login' | 'register'
type CoreWorkspacePage = Exclude<
  WorkspacePage,
  'overview' | 'items' | 'categories' | 'units' | 'imports' | 'receiving' | 'transfers' | 'counts'
>
function isCoreWorkspacePage(page: WorkspacePage): page is CoreWorkspacePage {
  return ['users', 'organisation', 'sites', 'ledger', 'audit'].includes(page)
}

function App() {
  const [session, setSession] = useState<WorkspaceSession | null>(null)
  const [checkingSession, setCheckingSession] = useState(() =>
    Boolean(window.localStorage.getItem(SESSION_KEY)),
  )
  const [authMode, setAuthMode] = useState<AuthMode>('login')
  const [authError, setAuthError] = useState('')
  const [notice, setNotice] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [databaseStatus, setDatabaseStatus] = useState<DatabaseStatus | null>(
    null,
  )
  const [databaseError, setDatabaseError] = useState('')
  const [refreshStatus, setRefreshStatus] = useState(0)

  useEffect(() => {
    let active = true
    const token = window.localStorage.getItem(SESSION_KEY)

    if (!token) {
      return () => {
        active = false
      }
    }

    getProfile(token)
      .then((profile) => {
        if (active) setSession({ ...profile, token })
      })
      .catch((error: unknown) => {
        if (!active) return

        if (error instanceof ApiError && error.status === 401) {
          window.localStorage.removeItem(SESSION_KEY)
        } else {
          setNotice(errorMessage(error))
        }
      })
      .finally(() => {
        if (active) setCheckingSession(false)
      })

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!session) return
    let active = true

    getDatabaseStatus()
      .then((status) => {
        if (active) setDatabaseStatus(status)
      })
      .catch((error: unknown) => {
        if (active) setDatabaseError(errorMessage(error))
      })

    return () => {
      active = false
    }
  }, [session, refreshStatus])

  async function handleAuthSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setAuthError('')
    setSubmitting(true)

    const formData = new FormData(event.currentTarget)
    const email = String(formData.get('email') ?? '').trim()
    const password = String(formData.get('password') ?? '')

    try {
      const nextSession =
        authMode === 'register'
          ? await register({
              companyName: String(formData.get('companyName') ?? '').trim(),
              companyCode: String(formData.get('companyCode') ?? '')
                .trim()
                .toUpperCase(),
              name: String(formData.get('name') ?? '').trim(),
              email,
              password,
            })
          : await login({
              email,
              password,
              ...(String(formData.get('companyCode') ?? '').trim()
                ? {
                    companyCode: String(formData.get('companyCode') ?? '')
                      .trim()
                      .toUpperCase(),
                  }
                : {}),
            })

      window.localStorage.setItem(SESSION_KEY, nextSession.token)
      setSession(nextSession)
      setNotice('')
    } catch (error) {
      setAuthError(errorMessage(error))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleLogout() {
    if (!session) return

    setNotice('')
    try {
      await logout(session.token)
      window.localStorage.removeItem(SESSION_KEY)
      setSession(null)
      setDatabaseStatus(null)
    } catch (error) {
      setNotice(errorMessage(error))
    }
  }

  if (checkingSession) {
    return (
      <main className="loading-screen" aria-live="polite">
        <span className="brand-mark">S</span>
        <p>Loading your workspace…</p>
      </main>
    )
  }

  if (!session) {
    return (
      <AuthScreen
        mode={authMode}
        error={authError}
        notice={notice}
        submitting={submitting}
        onSubmit={handleAuthSubmit}
        onModeChange={(mode) => {
          setAuthMode(mode)
          setAuthError('')
        }}
      />
    )
  }

  return (
    <Dashboard
      session={session}
      databaseStatus={databaseStatus}
      databaseError={databaseError}
      notice={notice}
      onLogout={handleLogout}
      onRefresh={() => {
        setDatabaseStatus(null)
        setDatabaseError('')
        setRefreshStatus((value) => value + 1)
      }}
      onOrganisationUpdated={(organisation) =>
        setSession((current) =>
          current ? { ...current, company: organisation } : current,
        )
      }
    />
  )
}

type AuthScreenProps = {
  mode: AuthMode
  error: string
  notice: string
  submitting: boolean
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  onModeChange: (mode: AuthMode) => void
}

function AuthScreen({
  mode,
  error,
  notice,
  submitting,
  onSubmit,
  onModeChange,
}: AuthScreenProps) {
  const isRegister = mode === 'register'

  return (
    <main className="auth-layout">
      <section className="auth-story">
        <a className="brand brand-light" href="/" aria-label="StockRoom home">
          <span className="brand-mark">S</span>
          <span>stockroom</span>
        </a>
        <div className="story-copy">
          <span className="eyebrow">INVENTORY, IN CONTROL</span>
          <h1>A clearer view of everything in stock.</h1>
          <p>
            Bring your team, locations and inventory workflows together in one
            workspace.
          </p>
        </div>
        <div className="story-note">
          <span className="story-dot" />
          Your workspace is private to your organisation
        </div>
        <div className="story-decoration" aria-hidden="true">
          <div className="decoration-card decoration-card-back" />
          <div className="decoration-card decoration-card-front">
            <span className="decoration-line decoration-line-wide" />
            <span className="decoration-line" />
            <span className="decoration-line decoration-line-short" />
            <span className="decoration-pill" />
          </div>
        </div>
      </section>

      <section className="auth-panel">
        <div className="auth-form-wrap">
          <div className="mobile-brand">
            <span className="brand-mark">S</span>
            <span>stockroom</span>
          </div>
          <div className="form-heading">
            <span className="eyebrow">
              {isRegister ? 'GET STARTED' : 'WELCOME BACK'}
            </span>
            <h2>{isRegister ? 'Create your workspace' : 'Sign in to StockRoom'}</h2>
            <p>
              {isRegister
                ? 'Set up your organisation and owner account.'
                : 'Enter your details to access your inventory workspace.'}
            </p>
          </div>

          {notice && <div className="notice-message">{notice}</div>}
          {error && (
            <div className="error-message" role="alert">
              {error}
            </div>
          )}

          <form className="auth-form" onSubmit={onSubmit}>
            {isRegister && (
              <>
                <label className="field">
                  <span>Your name</span>
                  <input
                    name="name"
                    type="text"
                    autoComplete="name"
                    placeholder="e.g. Alex Morgan"
                    minLength={2}
                    maxLength={100}
                    required
                  />
                </label>
                <label className="field">
                  <span>Organisation name</span>
                  <input
                    name="companyName"
                    type="text"
                    autoComplete="organization"
                    placeholder="e.g. Northstar Supplies"
                    minLength={2}
                    maxLength={100}
                    required
                  />
                </label>
              </>
            )}

            <label className="field">
              <span>Email address</span>
              <input
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@company.com"
                required
              />
            </label>

            {!isRegister && (
              <label className="field">
                <span>Company code <span className="optional">(if needed)</span></span>
                <input
                  name="companyCode"
                  type="text"
                  autoComplete="organization"
                  placeholder="Your organisation code"
                  minLength={2}
                  maxLength={30}
                />
              </label>
            )}

            {isRegister && (
              <label className="field">
                <span>Company code</span>
                <input
                  name="companyCode"
                  type="text"
                  autoComplete="off"
                  placeholder="e.g. NORTHSTAR"
                  minLength={2}
                  maxLength={30}
                  pattern="[A-Za-z0-9_-]+"
                  title="Use letters, numbers, underscores, or hyphens"
                  required
                />
                <small>Use a unique code for your organisation.</small>
              </label>
            )}

            <label className="field">
              <span>Password</span>
              <input
                name="password"
                type="password"
                autoComplete={isRegister ? 'new-password' : 'current-password'}
                placeholder={isRegister ? 'At least 8 characters' : 'Your password'}
                minLength={isRegister ? 8 : undefined}
                maxLength={72}
                required
              />
            </label>

            <button className="primary-button auth-submit" disabled={submitting}>
              {submitting
                ? 'Please wait…'
                : isRegister
                  ? 'Create workspace'
                  : 'Sign in'}
              {!submitting && <span aria-hidden="true">→</span>}
            </button>
          </form>

          <p className="auth-switch">
            {isRegister ? 'Already have a workspace?' : 'New to StockRoom?'}{' '}
            <button
              type="button"
              onClick={() => onModeChange(isRegister ? 'login' : 'register')}
            >
              {isRegister ? 'Sign in' : 'Create an account'}
            </button>
          </p>
          <p className="auth-footnote">
            Sign-up creates a new organisation and its first owner account.
          </p>
        </div>
      </section>
    </main>
  )
}

type DashboardProps = {
  session: WorkspaceSession
  databaseStatus: DatabaseStatus | null
  databaseError: string
  notice: string
  onLogout: () => void
  onRefresh: () => void
  onOrganisationUpdated: (organisation: Organisation) => void
}

function Dashboard({
  session,
  databaseStatus,
  databaseError,
  notice,
  onLogout,
  onRefresh,
  onOrganisationUpdated,
}: DashboardProps) {
  const [activePage, setActivePage] = useState<WorkspacePage>('overview')
  const canManage = session.user.role === 'OWNER' || session.user.role === 'ADMIN'
  const canManageCatalog = ['OWNER', 'ADMIN', 'MANAGER'].includes(
    session.user.role,
  )
  const modules: Array<{
    name: string
    detail: string
    icon: string
    page: Exclude<WorkspacePage, 'overview'>
    adminOnly: boolean
    catalogOnly?: boolean
  }> = [
    {
      name: 'Users & roles',
      detail: 'Team access and permissions',
      icon: 'UR',
      page: 'users',
      adminOnly: true,
    },
    {
      name: 'Organisation',
      detail: 'Company profile and site details',
      icon: 'OS',
      page: 'organisation',
      adminOnly: true,
    },
    {
      name: 'Company & sites',
      detail: 'Manage storage locations',
      icon: 'ST',
      page: 'sites',
      adminOnly: false,
    },
    {
      name: 'Stock ledger',
      detail: 'Inventory movement history',
      icon: 'SL',
      page: 'ledger',
      adminOnly: false,
    },
    {
      name: 'Audit trail',
      detail: 'Important workspace activity',
      icon: 'AT',
      page: 'audit',
      adminOnly: true,
    },
    {
      name: 'Item Master',
      detail: 'Products, SKUs and item details',
      icon: 'IM',
      page: 'items',
      adminOnly: false,
    },
    {
      name: 'Categories',
      detail: 'Organise products',
      icon: 'CT',
      page: 'categories',
      adminOnly: false,
      catalogOnly: true,
    },
    {
      name: 'Units',
      detail: 'Units and conversions',
      icon: 'UN',
      page: 'units',
      adminOnly: false,
      catalogOnly: true,
    },
    {
      name: 'Data Loader',
      detail: 'CSV item imports',
      icon: 'DL',
      page: 'imports',
      adminOnly: false,
      catalogOnly: true,
    },
    {
      name: 'Receiving',
      detail: 'Purchase orders and receipts',
      icon: 'RC',
      page: 'receiving',
      adminOnly: false,
    },
    {
      name: 'Transfers',
      detail: 'Dispatch and receive stock',
      icon: 'TR',
      page: 'transfers',
      adminOnly: false,
    },
    {
      name: 'Stock Counts',
      detail: 'Reconcile physical quantities',
      icon: 'SC',
      page: 'counts',
      adminOnly: false,
    },
  ]
  const availableModules = modules.filter(
    (module) =>
      (!module.adminOnly || canManage) &&
      (!('catalogOnly' in module) || !module.catalogOnly || canManageCatalog),
  )
  const pageTitle =
    activePage === 'overview'
      ? 'Overview'
      : modules.find((module) => module.page === activePage)?.name ?? 'Overview'

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <a className="brand sidebar-brand" href="/" aria-label="StockRoom">
          <span className="brand-mark">S</span>
          <span>stockroom</span>
        </a>
        <div className="workspace-switcher">
          <span className="workspace-avatar">
            {session.company.name.slice(0, 1).toUpperCase()}
          </span>
          <span className="workspace-name">
            <strong>{session.company.name}</strong>
            <small>{session.company.code}</small>
          </span>
          <span className="switcher-chevron" aria-hidden="true">⌄</span>
        </div>

        <nav className="side-nav" aria-label="Main navigation">
          <span className="nav-section-label">WORKSPACE</span>
          <button
            type="button"
            className={`nav-link nav-button ${activePage === 'overview' ? 'nav-link-active' : ''}`}
            onClick={() => setActivePage('overview')}
            aria-current={activePage === 'overview' ? 'page' : undefined}
          >
            <span className="nav-icon">OV</span>
            Overview
          </button>
          <span className="nav-section-label nav-section-spaced">MANAGEMENT</span>
          {availableModules.map((module) => (
            <button
              type="button"
              className={`nav-link nav-button ${activePage === module.page ? 'nav-link-active' : ''}`}
              key={module.name}
              onClick={() => setActivePage(module.page)}
              aria-current={activePage === module.page ? 'page' : undefined}
            >
              <span className="nav-icon">{module.icon}</span>
              <span>{module.name}</span>
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="user-mini">
            <span className="user-avatar">
              {session.user.name.slice(0, 1).toUpperCase()}
            </span>
            <span className="user-mini-copy">
              <strong>{session.user.name}</strong>
              <small>{session.user.role}</small>
            </span>
            <button className="logout-button" onClick={onLogout} title="Sign out">
              ↗
            </button>
          </div>
        </div>
      </aside>

      <section className="main-panel" id="overview">
        <header className="topbar">
          <div className="breadcrumb">
            <span>Workspace</span>
            <span className="breadcrumb-separator">/</span>
            <strong>{pageTitle}</strong>
          </div>
          <div className="topbar-actions">
            <span className="role-badge">{session.user.role}</span>
            <button className="topbar-user" onClick={onLogout}>
              <span className="user-avatar user-avatar-small">
                {session.user.name.slice(0, 1).toUpperCase()}
              </span>
              <span>{session.user.name}</span>
              <span aria-hidden="true">⌄</span>
            </button>
          </div>
        </header>

        <div className="dashboard-content">
          {notice && <div className="notice-message dashboard-notice">{notice}</div>}
          {activePage === 'overview' ? (
            <>
              <div className="welcome-row">
                <div>
                  <span className="eyebrow">YOUR WORKSPACE</span>
                  <h1>Good to have you, {session.user.name.split(' ')[0]}.</h1>
                  <p>Here’s the current status of your StockRoom setup.</p>
                </div>
                <button className="outline-button" onClick={onRefresh}>
                  <span aria-hidden="true">↻</span> Refresh status
                </button>
              </div>

              <section className="status-grid" aria-label="Workspace status">
                <article className="status-card">
                  <div className="status-card-heading">
                    <span>API SERVICE</span>
                    <span className="status-indicator status-indicator-live" />
                  </div>
                  <strong className="status-value">Connected</strong>
                  <span className="status-caption">Core services are ready</span>
                </article>
                <article className="status-card">
                  <div className="status-card-heading">
                    <span>DATABASE</span>
                    <span
                      className={`status-indicator ${databaseStatus ? 'status-indicator-live' : databaseError ? 'status-indicator-error' : ''}`}
                    />
                  </div>
                  <strong className="status-value">
                    {databaseStatus
                      ? 'Connected'
                      : databaseError
                        ? 'Unavailable'
                        : 'Checking…'}
                  </strong>
                  <span className="status-caption">
                    {databaseStatus
                      ? `${databaseStatus.companyCount} organisation${databaseStatus.companyCount === 1 ? '' : 's'} in database`
                      : databaseError || 'Checking database connection'}
                  </span>
                </article>
                <article className="status-card">
                  <div className="status-card-heading">
                    <span>YOUR ROLE</span>
                    <span className="status-icon">ID</span>
                  </div>
                  <strong className="status-value">{session.user.role}</strong>
                  <span className="status-caption">Access for {session.company.name}</span>
                </article>
              </section>

              <section className="module-section">
                <div className="section-heading">
                  <div>
                    <span className="eyebrow">CORE AREAS</span>
                    <h2>Workspace modules</h2>
                  </div>
                  <span className="coming-soon-label">READY TO USE</span>
                </div>
                <div className="module-grid">
                  {availableModules.map((module) => (
                    <button
                      className="module-card module-card-button"
                      key={module.name}
                      onClick={() => setActivePage(module.page)}
                    >
                      <span className="module-icon">{module.icon}</span>
                      <span className="module-card-copy">
                        <strong>{module.name}</strong>
                        <span>{module.detail}</span>
                      </span>
                      <span className="module-arrow" aria-hidden="true">→</span>
                    </button>
                  ))}
                </div>
              </section>

              <section className="next-step-card">
                <div className="next-step-symbol">✓</div>
                <div>
                  <span className="eyebrow">FOUNDATION READY</span>
                  <h2>Your account and organisation are connected.</h2>
                  <p>
                    Manage organisation members, locations and stock movements
                    from the workspace modules.
                  </p>
                </div>
              </section>
            </>
          ) : isCoreWorkspacePage(activePage) ? (
            <WorkspaceModules
              key={activePage}
              page={activePage}
              session={session}
              onOrganisationUpdated={(organisation) =>
                onOrganisationUpdated(organisation)
              }
            />
          ) : (
            <InventoryModules
              key={activePage}
              page={activePage}
              session={session}
            />
          )}
          <footer className="dashboard-footer">
            <span>StockRoom Inventory Core</span>
            <span>Signed in as {session.user.email}</span>
          </footer>
        </div>
      </section>
    </main>
  )
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

export default App
