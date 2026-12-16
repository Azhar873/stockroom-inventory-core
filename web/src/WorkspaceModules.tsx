import { useEffect, useState, type FormEvent } from 'react'
import { io } from 'socket.io-client'
import {
  API_BASE_URL,
  createMember,
  createMovement,
  createSite,
  getAuditEntries,
  getItems,
  getLedger,
  getMembers,
  getOrganisation,
  getRoles,
  getSites,
  getStockLevels,
  updateMember,
  updateOrganisation,
  updateSite,
  type AuditEntry,
  type InventoryItem,
  type Member,
  type Organisation,
  type RoleDefinition,
  type Site,
  type StockMovement,
  type StockLevel,
  type WorkspacePage,
  type WorkspaceSession,
} from './lib/api'
import './WorkspaceModules.css'

type ModulePage = Exclude<
  WorkspacePage,
  'overview' | 'items' | 'categories' | 'units' | 'imports' | 'receiving' | 'transfers' | 'counts'
>

type WorkspaceModulesProps = {
  page: ModulePage
  session: WorkspaceSession
  onOrganisationUpdated: (organisation: Organisation) => void
}

const pageDetails: Record<ModulePage, { title: string; description: string }> = {
  users: {
    title: 'Users & roles',
    description: 'Manage organisation members and their access levels.',
  },
  organisation: {
    title: 'Organisation',
    description: 'Update the details associated with this workspace.',
  },
  sites: {
    title: 'Company & sites',
    description: 'Manage the locations used to organise stock activity.',
  },
  ledger: {
    title: 'Stock ledger',
    description: 'Record and review the organisation’s stock movements.',
  },
  audit: {
    title: 'Audit trail',
    description: 'Review important changes and actions in this workspace.',
  },
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

function displayDate(value: string) {
  return new Date(value).toLocaleString()
}

export default function WorkspaceModules({
  page,
  session,
  onOrganisationUpdated,
}: WorkspaceModulesProps) {
  const [members, setMembers] = useState<Member[]>([])
  const [roles, setRoles] = useState<RoleDefinition[]>([])
  const [organisation, setOrganisation] = useState<Organisation | null>(null)
  const [sites, setSites] = useState<Site[]>([])
  const [items, setItems] = useState<InventoryItem[]>([])
  const [movements, setMovements] = useState<StockMovement[]>([])
  const [stockLevels, setStockLevels] = useState<StockLevel[]>([])
  const [stockUpdatesConnected, setStockUpdatesConnected] = useState(false)
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reload, setReload] = useState(0)
  const canManageSites = ['OWNER', 'ADMIN', 'MANAGER'].includes(
    session.user.role,
  )
  const canRecordMovements = session.user.role !== 'VIEWER'

  useEffect(() => {
    let active = true

    const load = async () => {
      try {
        if (page === 'users') {
          const [nextMembers, nextRoles, nextSites] = await Promise.all([
            getMembers(session.token),
            getRoles(session.token),
            getSites(session.token),
          ])
          if (active) {
            setMembers(nextMembers)
            setRoles(nextRoles)
            setSites(nextSites)
          }
        } else if (page === 'organisation') {
          const result = await getOrganisation(session.token)
          if (active) setOrganisation(result)
        } else if (page === 'sites') {
          const result = await getSites(session.token)
          if (active) setSites(result)
        } else if (page === 'ledger') {
          const [nextMovements, nextSites, nextItems, nextStockLevels] = await Promise.all([
            getLedger(session.token),
            getSites(session.token),
            getItems(session.token),
            getStockLevels(session.token),
          ])
          if (active) {
            setMovements(nextMovements)
            setSites(nextSites)
            setItems(nextItems)
            setStockLevels(nextStockLevels)
          }
        } else {
          const result = await getAuditEntries(session.token)
          if (active) setAuditEntries(result)
        }
      } catch (loadError) {
        if (active) setError(messageOf(loadError))
      } finally {
        if (active) setLoading(false)
      }
    }

    void load()
    return () => {
      active = false
    }
  }, [page, reload, session.token])

  useEffect(() => {
    if (page !== 'ledger') {
      setStockUpdatesConnected(false)
      return
    }

    const socket = io(API_BASE_URL, { auth: { token: session.token } })
    const handleStockUpdate = () => setReload((value) => value + 1)
    const handleConnect = () => setStockUpdatesConnected(true)
    const handleDisconnect = () => setStockUpdatesConnected(false)
    socket.on('stock:updated', handleStockUpdate)
    socket.on('connect', handleConnect)
    socket.on('disconnect', handleDisconnect)
    socket.on('connect_error', handleDisconnect)

    return () => {
      socket.disconnect()
      setStockUpdatesConnected(false)
    }
  }, [page, session.token])

  function reloadPage() {
    setError('')
    setLoading(true)
    setReload((value) => value + 1)
  }

  async function handleCreateMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const targetForm = event.currentTarget
    const form = new FormData(targetForm)
    const password = String(form.get('password') ?? '')
    setSubmitting(true)
    setError('')
    setNotice('')
    try {
      await createMember(session.token, {
        name: String(form.get('name') ?? '').trim(),
        email: String(form.get('email') ?? '').trim(),
        ...(password ? { password } : {}),
        role: String(form.get('role') ?? 'STAFF'),
        siteIds: form
          .getAll('siteIds')
          .filter((value): value is string => typeof value === 'string'),
      })
      setNotice('Member added to the organisation.')
      targetForm.reset()
      reloadPage()
    } catch (submitError) {
      setError(messageOf(submitError))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleUpdateMember(
    event: FormEvent<HTMLFormElement>,
    member: Member,
  ) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setSubmitting(true)
    setError('')
    setNotice('')
    try {
      await updateMember(session.token, member.membershipId, {
        name: String(form.get('name') ?? '').trim(),
        email: String(form.get('email') ?? '').trim(),
        role: String(form.get('role') ?? member.role),
        isActive: form.get('isActive') === 'true',
        siteIds: form
          .getAll('siteIds')
          .filter((value): value is string => typeof value === 'string'),
      })
      setNotice(`Updated access for ${member.name}.`)
      reloadPage()
    } catch (submitError) {
      setError(messageOf(submitError))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleOrganisationUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setSubmitting(true)
    setError('')
    setNotice('')
    try {
      const updated = await updateOrganisation(
        session.token,
        String(form.get('name') ?? '').trim(),
      )
      setOrganisation(updated)
      onOrganisationUpdated(updated)
      setNotice('Organisation details updated.')
    } catch (submitError) {
      setError(messageOf(submitError))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleCreateSite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const targetForm = event.currentTarget
    const form = new FormData(targetForm)
    setSubmitting(true)
    setError('')
    setNotice('')
    try {
      await createSite(session.token, {
        name: String(form.get('name') ?? '').trim(),
        code: String(form.get('code') ?? '').trim(),
        address: String(form.get('address') ?? '').trim(),
      })
      setNotice('Site created.')
      targetForm.reset()
      reloadPage()
    } catch (submitError) {
      setError(messageOf(submitError))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleUpdateSite(
    event: FormEvent<HTMLFormElement>,
    site: Site,
  ) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setSubmitting(true)
    setError('')
    setNotice('')
    try {
      await updateSite(session.token, site.id, {
        name: String(form.get('name') ?? '').trim(),
        code: String(form.get('code') ?? '').trim(),
        address: String(form.get('address') ?? '').trim() || null,
        isActive: form.get('isActive') === 'true',
      })
      setNotice(`Updated ${site.name}.`)
      reloadPage()
    } catch (submitError) {
      setError(messageOf(submitError))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleCreateMovement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const targetForm = event.currentTarget
    const form = new FormData(targetForm)
    const movementType = String(form.get('movementType') ?? 'RECEIPT')
    const direction =
      movementType === 'RECEIPT' || movementType === 'TRANSFER_IN'
        ? 'IN'
        : movementType === 'ISSUE' || movementType === 'TRANSFER_OUT'
          ? 'OUT'
          : String(form.get('direction') ?? 'IN')
    setSubmitting(true)
    setError('')
    setNotice('')
    try {
      await createMovement(session.token, {
        siteId: String(form.get('siteId') ?? ''),
        itemId: String(form.get('itemId') ?? ''),
        movementType,
        direction,
        quantity: Number(form.get('quantity')),
        notes: String(form.get('notes') ?? '').trim(),
        idempotencyKey: crypto.randomUUID(),
      })
      setNotice('Stock movement recorded.')
      targetForm.reset()
      reloadPage()
    } catch (submitError) {
      setError(messageOf(submitError))
    } finally {
      setSubmitting(false)
    }
  }

  const detail = pageDetails[page]

  return (
    <section className="feature-page">
      <div className="feature-heading">
        <div>
          <span className="eyebrow">WORKSPACE MANAGEMENT</span>
          <h1>{detail.title}</h1>
          <p>{detail.description}</p>
        </div>
        <span className="feature-role">{session.user.role}</span>
      </div>

      {notice && <div className="module-notice" role="status">{notice}</div>}
      {error && <div className="module-error" role="alert">{error}</div>}
      {loading ? (
        <div className="module-empty">Loading {detail.title.toLowerCase()}…</div>
      ) : (
        <>
          {page === 'users' && (
            <section className="module-section-content">
              <form className="module-form" onSubmit={handleCreateMember}>
                <h2>Add a member</h2>
                <div className="form-grid form-grid-five">
                  <label>
                    Name
                    <input name="name" minLength={2} maxLength={100} required />
                  </label>
                  <label>
                    Email
                    <input name="email" type="email" required />
                  </label>
                  <label>
                    Password <small>(required for a new account)</small>
                    <input
                      name="password"
                      type="password"
                      minLength={8}
                      maxLength={72}
                      autoComplete="new-password"
                    />
                  </label>
                  <label>
                    Role
                    <select name="role" defaultValue="STAFF">
                      {roles
                        .filter(
                          (role) =>
                            session.user.role === 'OWNER' ||
                            (role.name !== 'OWNER' && role.name !== 'ADMIN'),
                        )
                        .map((role) => (
                        <option key={role.name} value={role.name}>{role.name}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Site access
                    <select name="siteIds" multiple size={3}>
                      {sites
                        .filter((site) => site.isActive)
                        .map((site) => (
                          <option key={site.id} value={site.id}>
                            {site.name} ({site.code})
                          </option>
                        ))}
                    </select>
                  </label>
                </div>
                <button className="primary-button module-submit" disabled={submitting}>
                  Add member
                </button>
                <p className="module-help">
                  If the email already belongs to a StockRoom account, leave
                  password blank to add that person to this organisation.
                  Staff and Viewer roles only see sites selected for them.
                </p>
              </form>

              <div className="module-table-wrap">
                <table className="module-table">
                  <thead>
                    <tr>
                      <th>Member</th>
                      <th>Role</th>
                      <th>Access</th>
                      <th>Update member</th>
                    </tr>
                  </thead>
                  <tbody>
                    {members.map((member) => (
                      <tr key={member.membershipId}>
                        <td>
                          <strong>{member.name}</strong>
                          <small>{member.email}</small>
                        </td>
                        <td><span className="table-role">{member.role}</span></td>
                        <td>
                          <span className={`access-state ${member.isActive ? 'access-active' : 'access-inactive'}`}>
                            {member.isActive ? 'Active' : 'Deactivated'}
                          </span>
                        </td>
                        <td>
                          <form
                            className="inline-edit-form"
                            onSubmit={(event) => handleUpdateMember(event, member)}
                          >
                            <input name="name" aria-label="Member name" defaultValue={member.name} required />
                            <input name="email" type="email" aria-label="Member email" defaultValue={member.email} required />
                            <select name="role" aria-label="Member role" defaultValue={member.role}>
                              {Array.from(
                                new Set([
                                  ...roles
                                    .filter(
                                      (role) =>
                                        session.user.role === 'OWNER' ||
                                        (role.name !== 'OWNER' && role.name !== 'ADMIN'),
                                    )
                                    .map((role) => role.name),
                                  member.role,
                                ]),
                              ).map((role) => (
                                <option key={role} value={role}>{role}</option>
                              ))}
                            </select>
                            <select name="isActive" aria-label="Member access status" defaultValue={String(member.isActive)}>
                              <option value="true">Active</option>
                              <option value="false">Deactivated</option>
                            </select>
                            <select
                              name="siteIds"
                              aria-label="Member site access"
                              multiple
                              size={2}
                              defaultValue={member.siteIds}
                            >
                              {sites
                                .filter((site) => site.isActive)
                                .map((site) => (
                                  <option key={site.id} value={site.id}>
                                    {site.name}
                                  </option>
                                ))}
                            </select>
                            <button className="small-button" disabled={submitting}>Save</button>
                          </form>
                        </td>
                      </tr>
                    ))}
                    {members.length === 0 && (
                      <tr><td colSpan={4}>No members found.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="role-matrix">
                <h2>Role permissions</h2>
                <div className="role-matrix-grid">
                  {roles.map((role) => (
                    <article className="role-permission-card" key={role.name}>
                      <strong>{role.name}</strong>
                      <ul>
                        {role.permissions.map((permission) => (
                          <li key={permission}>{permission.replaceAll(':', ' ')}</li>
                        ))}
                      </ul>
                    </article>
                  ))}
                </div>
              </div>
            </section>
          )}

          {page === 'organisation' && organisation && (
            <form className="module-form organisation-form" onSubmit={handleOrganisationUpdate}>
              <h2>Organisation details</h2>
              <div className="form-grid form-grid-two">
                <label>
                  Organisation name
                  <input name="name" defaultValue={organisation.name} minLength={2} maxLength={100} required />
                </label>
                <label>
                  Company code
                  <input value={organisation.code} readOnly />
                  <small>Company code is permanent and used when signing in.</small>
                </label>
              </div>
              <button className="primary-button module-submit" disabled={submitting}>
                Save changes
              </button>
            </form>
          )}

          {page === 'sites' && (
            <section className="module-section-content">
              {canManageSites && (
                <form className="module-form" onSubmit={handleCreateSite}>
                  <h2>Add a site</h2>
                  <div className="form-grid form-grid-three">
                    <label>
                      Site name
                      <input name="name" minLength={2} maxLength={100} required />
                    </label>
                    <label>
                      Site code
                      <input name="code" minLength={2} maxLength={30} pattern="[A-Za-z0-9_-]+" required />
                    </label>
                    <label>
                      Address
                      <input name="address" maxLength={250} />
                    </label>
                  </div>
                  <button className="primary-button module-submit" disabled={submitting}>Create site</button>
                </form>
              )}
              <div className="site-list">
                {sites.map((site) =>
                  canManageSites ? (
                    <form
                      className="site-edit-card"
                      key={site.id}
                      onSubmit={(event) => handleUpdateSite(event, site)}
                    >
                      <div className="site-edit-heading">
                        <span className="module-icon">ST</span>
                        <span className={`access-state ${site.isActive ? 'access-active' : 'access-inactive'}`}>
                          {site.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </div>
                      <div className="form-grid form-grid-three">
                        <label>Name<input name="name" defaultValue={site.name} required /></label>
                        <label>Code<input name="code" defaultValue={site.code} required /></label>
                        <label>Address<input name="address" defaultValue={site.address ?? ''} /></label>
                      </div>
                      <div className="site-edit-actions">
                        <label className="status-select">
                          Status
                          <select name="isActive" defaultValue={String(site.isActive)}>
                            <option value="true">Active</option>
                            <option value="false">Inactive</option>
                          </select>
                        </label>
                        <button className="small-button" disabled={submitting}>Save site</button>
                      </div>
                    </form>
                  ) : (
                    <article className="site-edit-card" key={site.id}>
                      <div className="site-edit-heading">
                        <span className="module-icon">ST</span>
                        <span className={`access-state ${site.isActive ? 'access-active' : 'access-inactive'}`}>
                          {site.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </div>
                      <strong className="site-readonly-name">{site.name} · {site.code}</strong>
                      <p className="module-help">{site.address || 'No address provided'}</p>
                    </article>
                  ),
                )}
                {sites.length === 0 && <div className="module-empty">No sites created yet.</div>}
              </div>
            </section>
          )}

          {page === 'ledger' && (
            <section className="module-section-content">
              <div className="module-help" role="status">
                {stockUpdatesConnected
                  ? 'Live stock updates connected.'
                  : 'Live stock updates reconnecting; displayed quantities may be out of date.'}
              </div>
              {canRecordMovements ? (
                <form className="module-form" onSubmit={handleCreateMovement}>
                <h2>Record a stock movement</h2>
                {items.length === 0 && (
                  <div className="module-help">
                    No active items are available. Add items through the Item
                    Master module before recording stock movements.
                  </div>
                )}
                <div className="form-grid form-grid-four">
                  <label>
                    Site
                    <select name="siteId" required defaultValue="">
                      <option value="" disabled>Select a site</option>
                      {sites.filter((site) => site.isActive).map((site) => (
                        <option key={site.id} value={site.id}>{site.name} ({site.code})</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Item
                    <select name="itemId" required defaultValue="" disabled={items.length === 0}>
                      <option value="" disabled>Select an item</option>
                      {items.map((item) => (
                        <option key={item.id} value={item.id}>{item.name} · {item.sku}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Movement type
                    <select name="movementType" defaultValue="RECEIPT">
                      <option value="RECEIPT">Receipt (in)</option>
                      <option value="ISSUE">Issue (out)</option>
                      <option value="TRANSFER_IN">Transfer in</option>
                      <option value="TRANSFER_OUT">Transfer out</option>
                      <option value="COUNT_ADJUSTMENT">Count adjustment</option>
                    </select>
                  </label>
                  <label>
                    Quantity
                    <input name="quantity" type="number" min="0.001" step="0.001" required />
                  </label>
                  <label>
                    Count adjustment direction
                    <select name="direction" defaultValue="IN">
                      <option value="IN">Increase stock</option>
                      <option value="OUT">Decrease stock</option>
                    </select>
                  </label>
                  <label>
                    Notes
                    <input name="notes" maxLength={500} />
                  </label>
                </div>
                <button className="primary-button module-submit" disabled={submitting || items.length === 0}>
                  Record movement
                </button>
                </form>
              ) : (
                <div className="module-empty">
                  Your Viewer role can review the stock ledger but cannot record
                  movements.
                </div>
              )}

              <h2>Current stock levels</h2>
              <div className="module-table-wrap">
                <table className="module-table">
                  <thead>
                    <tr><th>Item</th><th>Site</th><th>On hand</th></tr>
                  </thead>
                  <tbody>
                    {stockLevels.map((level) => (
                      <tr key={`${level.site.id}:${level.item.id}`}>
                        <td><strong>{level.item.name}</strong><small>{level.item.sku}</small></td>
                        <td>{level.site.name}<small>{level.site.code}</small></td>
                        <td>{level.quantity} {level.item.unit}</td>
                      </tr>
                    ))}
                    {stockLevels.length === 0 && (
                      <tr><td colSpan={3}>No stock movements recorded yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="module-table-wrap">
                <table className="module-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Item</th>
                      <th>Site</th>
                      <th>Movement</th>
                      <th>Quantity</th>
                      <th>Recorded by</th>
                    </tr>
                  </thead>
                  <tbody>
                    {movements.map((movement) => (
                      <tr key={movement.id}>
                        <td>{displayDate(movement.createdAt)}</td>
                        <td><strong>{movement.item.name}</strong><small>{movement.item.sku}</small></td>
                        <td>{movement.site.name}<small>{movement.site.code}</small></td>
                        <td><span className={`movement-direction movement-${movement.direction.toLowerCase()}`}>{movement.movementType.replaceAll('_', ' ')}</span></td>
                        <td>{movement.direction === 'OUT' ? '−' : '+'}{movement.quantity} {movement.item.unit}</td>
                        <td>{movement.performedBy?.name ?? 'Unknown'}</td>
                      </tr>
                    ))}
                    {movements.length === 0 && (
                      <tr><td colSpan={6}>No stock movements recorded yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {page === 'audit' && (
            <div className="module-table-wrap">
              <table className="module-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Action</th>
                    <th>Record</th>
                    <th>Details</th>
                    <th>Performed by</th>
                  </tr>
                </thead>
                <tbody>
                  {auditEntries.map((entry) => (
                    <tr key={entry.id}>
                      <td>{displayDate(entry.createdAt)}</td>
                      <td><span className="table-role">{entry.action.replaceAll('_', ' ')}</span></td>
                      <td>{entry.entityType}</td>
                      <td>{entry.summary ?? entry.entityId ?? '—'}</td>
                      <td>{entry.actor?.name ?? 'System'}<small>{entry.actor?.email ?? ''}</small></td>
                    </tr>
                  ))}
                  {auditEntries.length === 0 && (
                    <tr><td colSpan={5}>No audit events recorded yet.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  )
}
