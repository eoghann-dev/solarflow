import { useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'

import { useAuth } from '../app/useAuth.js'
import InstallPrompt from './InstallPrompt.jsx'
import WarrantyAlertsIndicator from './WarrantyAlertsIndicator.jsx'

const navigation = [
  { label: 'Dashboard', icon: '⌂', to: '/' },
  { label: 'Inventory', icon: '▦', to: '/inventory' },
  { label: 'Customers', icon: '◉', to: '/customers' },
  { label: 'Quotations', icon: '▤', to: '/quotations' },
  { label: 'Installations', icon: '⌁', to: '/installations' },
  { label: 'Invoices', icon: '▧', to: '/invoices' },
  { label: 'Warranties', icon: '◈', to: '/warranties' },
]

function getSectionLabel(pathname) {
  if (pathname === '/') {
    return 'Dashboard'
  }

  const match = navigation.find(
    (item) => item.to !== '/' && (pathname === item.to || pathname.startsWith(`${item.to}/`)),
  )

  return match?.label ?? 'Workspace'
}

function getInitials(username) {
  if (!username) {
    return 'SF'
  }

  return username.slice(0, 2).toUpperCase()
}

export default function AppShell() {
  const { user, logout } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [menuOpen, setMenuOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [signOutError, setSignOutError] = useState('')

  const username = user?.username ?? 'Administrator'
  const section = getSectionLabel(location.pathname)

  async function handleSignOut() {
    setSigningOut(true)
    setSignOutError('')

    try {
      await logout()
      setMenuOpen(false)
      navigate('/login', { replace: true })
    } catch (error) {
      setSignOutError(error?.message || 'Unable to sign out right now.')
      setSigningOut(false)
    }
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">S</div>
          <div>
            <strong>solarflow</strong>
            <span>Operations hub</span>
          </div>
        </div>

        <nav aria-label="Primary navigation">
          <p className="nav-heading">Workspace</p>
          {navigation.map((item) => (
            <NavLink
              className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
              end={item.to === '/'}
              key={item.to}
              title={item.label}
              to={item.to}
            >
              <span className="nav-icon" aria-hidden="true">{item.icon}</span>
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="profile">
            <div className="avatar">{getInitials(user?.username)}</div>
            <div>
              <strong>{username}</strong>
              <span>Administrator</span>
            </div>
          </div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb">
            <span>Workspace</span>
            <b aria-hidden="true">/</b>
            <strong>{section}</strong>
          </div>
          <div className="topbar-actions">
            <InstallPrompt />
            <WarrantyAlertsIndicator />
            <div className="user-menu">
              <button
                aria-expanded={menuOpen}
                aria-label={`Account menu for ${username}`}
                className="user-button"
                onClick={() => setMenuOpen((open) => !open)}
                type="button"
              >
                <span className="avatar small">{getInitials(user?.username)}</span>
                <span className="user-name">{username}</span>
                <b aria-hidden="true">⌄</b>
              </button>
              {menuOpen ? (
                <div className="user-menu-panel">
                  <div className="user-menu-header">
                    <strong>{username}</strong>
                    <span>Administrator</span>
                  </div>
                  {signOutError ? (
                    <p className="menu-error" role="alert">{signOutError}</p>
                  ) : null}
                  <button
                    className="menu-action"
                    disabled={signingOut}
                    onClick={handleSignOut}
                    type="button"
                  >
                    {signingOut ? 'Signing out…' : 'Sign out'}
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </header>

        <div className="page-content">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
