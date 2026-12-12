import { useEffect, useState, type FormEvent } from 'react'
import {
  createCategory,
  createItem,
  createPurchaseOrder,
  createStockCount,
  createTransfer,
  createUnit,
  createUnitConversion,
  convertUnit,
  cancelPurchaseOrder,
  dispatchTransfer,
  getCategories,
  getItemImportReport,
  getItems,
  getPurchaseOrders,
  getSites,
  getStockCounts,
  getTransfers,
  getUnits,
  importItemsCsv,
  receivePurchaseOrder,
  receiveTransfer,
  updateCategory,
  updateItem,
  updateStockCountStatus,
  updateUnit,
  type Category,
  type ImportReport,
  type InventoryItem,
  type PurchaseOrder,
  type Site,
  type StockCountRecord,
  type StockTransfer,
  type UnitConversionDefinition,
  type UnitDefinition,
  type WorkspacePage,
  type WorkspaceSession,
} from './lib/api'
import './InventoryModules.css'

type InventoryPage = Extract<
  WorkspacePage,
  'items' | 'categories' | 'units' | 'imports' | 'receiving' | 'transfers' | 'counts'
>

type InventoryModulesProps = {
  page: InventoryPage
  session: WorkspaceSession
}

const pageDetails: Record<InventoryPage, { title: string; description: string }> = {
  items: { title: 'Item master', description: 'Create and maintain products, SKUs and item details.' },
  categories: { title: 'Categories', description: 'Group items into categories for easier management.' },
  units: { title: 'Units & conversions', description: 'Define units and the conversion factors between them.' },
  imports: { title: 'Data loader', description: 'Import item records from a CSV file and review row-level results.' },
  receiving: { title: 'Purchase orders & receiving', description: 'Create supplier orders and receive stock, including partial deliveries.' },
  transfers: { title: 'Transfers', description: 'Dispatch stock between sites and record partial or final receipt.' },
  counts: { title: 'Stock counts', description: 'Compare physical stock with the ledger and submit variances for approval.' },
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

function displayDate(value: string) {
  return new Date(value).toLocaleString()
}

export default function InventoryModules({ page, session }: InventoryModulesProps) {
  const [items, setItems] = useState<InventoryItem[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [units, setUnits] = useState<UnitDefinition[]>([])
  const [conversions, setConversions] = useState<UnitConversionDefinition[]>([])
  const [sites, setSites] = useState<Site[]>([])
  const [orders, setOrders] = useState<PurchaseOrder[]>([])
  const [transfers, setTransfers] = useState<StockTransfer[]>([])
  const [counts, setCounts] = useState<StockCountRecord[]>([])
  const [report, setReport] = useState<ImportReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reload, setReload] = useState(0)
  const [search, setSearch] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [actionId, setActionId] = useState('')
  const [conversionResult, setConversionResult] = useState('')
  const canManageCatalog = ['OWNER', 'ADMIN', 'MANAGER'].includes(session.user.role)
  const canApproveCount = ['OWNER', 'ADMIN', 'MANAGER'].includes(session.user.role)

  useEffect(() => {
    let active = true
    const load = async () => {
      setLoading(true)
      setError('')
      try {
        if (page === 'items') {
          const [nextItems, nextCategories, nextUnits] = await Promise.all([
            getItems(session.token, { search, includeInactive: true }),
            getCategories(session.token),
            getUnits(session.token),
          ])
          if (active) {
            setItems(nextItems)
            setCategories(nextCategories)
            setUnits(nextUnits.units)
          }
        } else if (page === 'categories') {
          const result = await getCategories(session.token)
          if (active) setCategories(result)
        } else if (page === 'units') {
          const result = await getUnits(session.token)
          if (active) {
            setUnits(result.units)
            setConversions(result.conversions)
          }
        } else if (page === 'receiving') {
          const [nextOrders, nextItems, nextSites] = await Promise.all([
            getPurchaseOrders(session.token),
            getItems(session.token),
            getSites(session.token),
          ])
          if (active) {
            setOrders(nextOrders)
            setItems(nextItems)
            setSites(nextSites)
          }
        } else if (page === 'transfers') {
          const [nextTransfers, nextItems, nextSites] = await Promise.all([
            getTransfers(session.token),
            getItems(session.token),
            getSites(session.token),
          ])
          if (active) {
            setTransfers(nextTransfers)
            setItems(nextItems)
            setSites(nextSites)
          }
        } else if (page === 'counts') {
          const [nextCounts, nextItems, nextSites] = await Promise.all([
            getStockCounts(session.token),
            getItems(session.token),
            getSites(session.token),
          ])
          if (active) {
            setCounts(nextCounts)
            setItems(nextItems)
            setSites(nextSites)
          }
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
  }, [page, reload, search, session.token])

  useEffect(() => {
    if (
      page !== 'imports' ||
      !report ||
      !['QUEUED', 'PROCESSING'].includes(report.status)
    ) return

    let active = true
    let timer: number
    const poll = async () => {
      try {
        const updated = await getItemImportReport(session.token, report.id)
        if (!active) return
        setReport(updated)
        if (['QUEUED', 'PROCESSING'].includes(updated.status)) {
          timer = window.setTimeout(() => void poll(), 1000)
        } else if (updated.status === 'COMPLETED') {
          setNotice(`Import finished: ${updated.importedRows} loaded or corrected, ${updated.failedRows} skipped.`)
        }
      } catch (pollError) {
        if (active) setError(messageOf(pollError))
      }
    }

    timer = window.setTimeout(() => void poll(), 750)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [page, report?.id, report?.status, session.token])

  function refresh(message?: string) {
    setError('')
    if (message) setNotice(message)
    setLoading(true)
    setReload((value) => value + 1)
  }

  async function submit(
    event: FormEvent<HTMLFormElement>,
    action: (form: FormData) => Promise<string>,
  ) {
    event.preventDefault()
    const targetForm = event.currentTarget
    const form = new FormData(targetForm)
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const message = await action(form)
      refresh(message)
      targetForm.reset()
    } catch (submitError) {
      setError(messageOf(submitError))
    } finally {
      setBusy(false)
    }
  }

  async function runAction(id: string, action: () => Promise<void>, success: string) {
    setActionId(id)
    setError('')
    setNotice('')
    try {
      await action()
      refresh(success)
    } catch (actionError) {
      setError(messageOf(actionError))
    } finally {
      setActionId('')
    }
  }

  const detail = pageDetails[page]

  return (
    <section className="inventory-page">
      <div className="inventory-heading">
        <div>
          <span className="eyebrow">INVENTORY & OPERATIONS</span>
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
          {page === 'items' && (
            <section className="inventory-stack">
              {canManageCatalog && (
                <form
                  className="module-form"
                  onSubmit={(event) => submit(event, async (form) => {
                    await createItem(session.token, {
                      sku: String(form.get('sku') ?? '').trim(),
                      name: String(form.get('name') ?? '').trim(),
                      unit: String(form.get('unit') ?? '').trim(),
                      description: String(form.get('description') ?? '').trim(),
                      barcode: String(form.get('barcode') ?? '').trim(),
                      ...(String(form.get('categoryId') ?? '')
                        ? { categoryId: String(form.get('categoryId')) }
                        : {}),
                      ...(String(form.get('unitId') ?? '')
                        ? { unitId: String(form.get('unitId')) }
                        : {}),
                    })
                    return 'Item created.'
                  })}
                >
                  <h2>Add an item</h2>
                  <div className="inventory-form-grid inventory-form-six">
                    <label>SKU<input name="sku" maxLength={80} required /></label>
                    <label>Item name<input name="name" minLength={2} maxLength={160} required /></label>
                    <label>Unit<input name="unit" defaultValue="pcs" maxLength={30} required /></label>
                    <label>Category
                      <select name="categoryId" defaultValue="">
                        <option value="">No category</option>
                        {categories.filter((category) => category.isActive).map((category) => (
                          <option key={category.id} value={category.id}>{category.name}</option>
                        ))}
                      </select>
                    </label>
                    <label>Unit definition
                      <select name="unitId" defaultValue="">
                        <option value="">Use unit label</option>
                        {units.filter((unit) => unit.isActive).map((unit) => (
                          <option key={unit.id} value={unit.id}>{unit.name} ({unit.symbol})</option>
                        ))}
                      </select>
                    </label>
                    <label>Barcode<input name="barcode" maxLength={100} /></label>
                    <label className="inventory-span-two">Description<input name="description" maxLength={2000} /></label>
                  </div>
                  <button className="primary-button module-submit" disabled={busy}>Add item</button>
                </form>
              )}
              <div className="inventory-toolbar">
                <form
                  className="inventory-search"
                  onSubmit={(event) => {
                    event.preventDefault()
                    setSearch(searchInput.trim())
                  }}
                >
                  <input
                    value={searchInput}
                    onChange={(event) => setSearchInput(event.target.value)}
                    placeholder="Search SKU, item name or barcode"
                    aria-label="Search items"
                  />
                  <button className="small-button">Search</button>
                </form>
                <span>{items.length} item{items.length === 1 ? '' : 's'} shown</span>
              </div>
              <div className="module-table-wrap">
                <table className="module-table inventory-table">
                  <thead><tr><th>SKU / Item</th><th>Category</th><th>Unit</th><th>Barcode</th><th>Status</th>{canManageCatalog && <th>Update</th>}</tr></thead>
                  <tbody>
                    {items.map((item) => (
                      <tr key={item.id}>
                        <td><strong>{item.sku}</strong><small>{item.name}</small></td>
                        <td>{item.category?.name ?? '—'}</td>
                        <td>{item.unitDefinition?.symbol ?? item.unit}</td>
                        <td>{item.barcode || '—'}</td>
                        <td><span className={`access-state ${item.isActive ? 'access-active' : 'access-inactive'}`}>{item.isActive ? 'Active' : 'Inactive'}</span></td>
                        {canManageCatalog && (
                          <td>
                            <form
                              className="inline-edit-form item-edit-form"
                              onSubmit={(event) => {
                                const target = event.currentTarget
                                void submit(event, async (form) => {
                                  await updateItem(session.token, item.id, {
                                    sku: String(form.get('sku') ?? '').trim(),
                                    name: String(form.get('name') ?? '').trim(),
                                    unit: String(form.get('unit') ?? '').trim(),
                                    barcode: String(form.get('barcode') ?? '').trim() || null,
                                    categoryId: String(form.get('categoryId') ?? '') || null,
                                    unitId: String(form.get('unitId') ?? '') || null,
                                    isActive: form.get('isActive') === 'true',
                                  })
                                  target.reset()
                                  return `Updated ${item.sku}.`
                                })
                              }}
                            >
                              <input name="sku" aria-label="SKU" defaultValue={item.sku} required />
                              <input name="name" aria-label="Item name" defaultValue={item.name} required />
                              <input name="unit" aria-label="Unit" defaultValue={item.unit} required />
                              <input name="barcode" aria-label="Barcode" defaultValue={item.barcode ?? ''} />
                              <select name="categoryId" aria-label="Category" defaultValue={item.categoryId ?? ''}>
                                <option value="">No category</option>
                                {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                              </select>
                              <select name="unitId" aria-label="Unit definition" defaultValue={item.unitId ?? ''}>
                                <option value="">Use unit label</option>
                                {units.map((unit) => <option key={unit.id} value={unit.id}>{unit.symbol}</option>)}
                              </select>
                              <select name="isActive" aria-label="Item status" defaultValue={String(item.isActive ?? true)}>
                                <option value="true">Active</option><option value="false">Inactive</option>
                              </select>
                              <button className="small-button" disabled={busy}>Save</button>
                            </form>
                          </td>
                        )}
                      </tr>
                    ))}
                    {items.length === 0 && <tr><td colSpan={canManageCatalog ? 6 : 5}>No matching items.</td></tr>}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {page === 'categories' && (
            <section className="inventory-stack">
              {canManageCatalog && (
                <form className="module-form compact-inventory-form" onSubmit={(event) => submit(event, async (form) => {
                  await createCategory(session.token, String(form.get('name') ?? '').trim())
                  return 'Category created.'
                })}>
                  <h2>Add a category</h2>
                  <div className="inventory-inline-form">
                    <label>Category name<input name="name" minLength={2} maxLength={80} required /></label>
                    <button className="primary-button module-submit" disabled={busy}>Add category</button>
                  </div>
                </form>
              )}
              <div className="catalog-grid">
                {categories.map((category) => (
                  <form
                    className="catalog-card"
                    key={category.id}
                    onSubmit={(event) => submit(event, async (form) => {
                      await updateCategory(session.token, category.id, {
                        name: String(form.get('name') ?? '').trim(),
                        isActive: form.get('isActive') === 'true',
                      })
                      return `Updated ${category.name}.`
                    })}
                  >
                    <label>Name<input name="name" defaultValue={category.name} disabled={!canManageCatalog} required /></label>
                    <label>Status<select name="isActive" defaultValue={String(category.isActive)} disabled={!canManageCatalog}><option value="true">Active</option><option value="false">Inactive</option></select></label>
                    {canManageCatalog && <button className="small-button" disabled={busy}>Save category</button>}
                  </form>
                ))}
                {categories.length === 0 && <div className="module-empty">No categories created.</div>}
              </div>
            </section>
          )}

          {page === 'units' && (
            <section className="inventory-stack">
              {canManageCatalog && (
                <div className="unit-forms">
                  <form className="module-form compact-inventory-form" onSubmit={(event) => submit(event, async (form) => {
                    await createUnit(session.token, {
                      name: String(form.get('name') ?? '').trim(),
                      symbol: String(form.get('symbol') ?? '').trim(),
                    })
                    return 'Unit created.'
                  })}>
                    <h2>Add a unit</h2>
                    <div className="inventory-inline-form">
                      <label>Unit name<input name="name" maxLength={40} placeholder="Kilogram" required /></label>
                      <label>Symbol<input name="symbol" maxLength={12} placeholder="kg" required /></label>
                      <button className="primary-button module-submit" disabled={busy}>Add unit</button>
                    </div>
                  </form>
                  <form className="module-form compact-inventory-form" onSubmit={(event) => submit(event, async (form) => {
                    await createUnitConversion(session.token, {
                      fromUnitId: String(form.get('fromUnitId') ?? ''),
                      toUnitId: String(form.get('toUnitId') ?? ''),
                      factor: Number(form.get('factor')),
                    })
                    return 'Unit conversion added.'
                  })}>
                    <h2>Add a conversion</h2>
                    <div className="inventory-inline-form conversion-form">
                      <label>From<select name="fromUnitId" required defaultValue=""><option value="" disabled>Select unit</option>{units.filter((unit) => unit.isActive).map((unit) => <option key={unit.id} value={unit.id}>{unit.name} ({unit.symbol})</option>)}</select></label>
                      <label>To<select name="toUnitId" required defaultValue=""><option value="" disabled>Select unit</option>{units.filter((unit) => unit.isActive).map((unit) => <option key={unit.id} value={unit.id}>{unit.name} ({unit.symbol})</option>)}</select></label>
                      <label>Factor<input name="factor" type="number" min="0.00000001" step="any" placeholder="1 from = factor to" required /></label>
                      <button className="primary-button module-submit" disabled={busy}>Add conversion</button>
                    </div>
                  </form>
                </div>
              )}
              <div className="catalog-grid">
                {units.map((unit) => canManageCatalog ? (
                  <form
                    className="catalog-card unit-card-form"
                    key={unit.id}
                    onSubmit={(event) => submit(event, async (form) => {
                      await updateUnit(session.token, unit.id, {
                        name: String(form.get('name') ?? '').trim(),
                        symbol: String(form.get('symbol') ?? '').trim(),
                        isActive: form.get('isActive') === 'true',
                      })
                      return `Updated ${unit.name}.`
                    })}
                  >
                    <span className="unit-symbol">{unit.symbol}</span>
                    <label>Name<input name="name" defaultValue={unit.name} required /></label>
                    <label>Symbol<input name="symbol" defaultValue={unit.symbol} required /></label>
                    <label>Status<select name="isActive" defaultValue={String(unit.isActive)}><option value="true">Active</option><option value="false">Inactive</option></select></label>
                    <button className="small-button" disabled={busy}>Save unit</button>
                  </form>
                ) : (
                  <article className="catalog-card unit-card" key={unit.id}>
                    <span className="unit-symbol">{unit.symbol}</span>
                    <div><strong>{unit.name}</strong><small>{unit.isActive ? 'Active' : 'Inactive'}</small></div>
                  </article>
                ))}
                {units.length === 0 && <div className="module-empty">No units created.</div>}
              </div>
              <form className="module-form compact-inventory-form" onSubmit={(event) => submit(event, async (form) => {
                const result = await convertUnit(session.token, {
                  fromUnitId: String(form.get('fromUnitId') ?? ''),
                  toUnitId: String(form.get('toUnitId') ?? ''),
                  quantity: Number(form.get('quantity')),
                })
                setConversionResult(`${result.quantity} ${result.toSymbol}`)
                return `Converted ${form.get('quantity')} ${result.fromSymbol} to ${result.quantity} ${result.toSymbol}.`
              })}>
                <h2>Convert quantity</h2>
                <div className="inventory-inline-form conversion-form">
                  <label>Quantity<input name="quantity" type="number" min="0" step="any" required /></label>
                  <label>From<select name="fromUnitId" required defaultValue=""><option value="" disabled>Select unit</option>{units.map((unit) => <option key={unit.id} value={unit.id}>{unit.name} ({unit.symbol})</option>)}</select></label>
                  <label>To<select name="toUnitId" required defaultValue=""><option value="" disabled>Select unit</option>{units.map((unit) => <option key={unit.id} value={unit.id}>{unit.name} ({unit.symbol})</option>)}</select></label>
                  <button className="primary-button module-submit" disabled={busy}>Convert</button>
                </div>
                {conversionResult && <p className="module-help">Result: {conversionResult}</p>}
              </form>
              <div className="module-table-wrap">
                <table className="module-table">
                  <thead><tr><th>Conversion</th><th>Factor</th></tr></thead>
                  <tbody>
                    {conversions.map((conversion) => <tr key={conversion.id}><td>1 {conversion.fromUnit.symbol} = {conversion.factor} {conversion.toUnit.symbol}</td><td>{conversion.factor}</td></tr>)}
                    {conversions.length === 0 && <tr><td colSpan={2}>No conversions defined.</td></tr>}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {page === 'imports' && (
            <section className="inventory-stack">
              <form className="module-form" onSubmit={(event) => submit(event, async (form) => {
                const file = form.get('file')
                if (!(file instanceof File) || file.size === 0) throw new Error('Choose a CSV file first.')
                if (!file.name.toLowerCase().endsWith('.csv')) throw new Error('Only CSV files are supported in this version.')
                if (file.size > 1_000_000) throw new Error('CSV file must be 1 MB or smaller.')
                const result = await importItemsCsv(session.token, file.name, await file.text())
                setReport(result)
                return result.status === 'COMPLETED'
                  ? `This file already has a saved report: ${result.importedRows} loaded or corrected, ${result.failedRows} skipped.`
                  : 'Import queued. The row-by-row report will update when processing finishes.'
              })}>
                <h2>Upload item CSV</h2>
                <p className="import-instructions">Required columns: <code>sku,name,unit</code>. Optional columns: <code>description,barcode,category</code>. Categories must already exist. Rows are normalized where possible; invalid or duplicate rows are skipped. Re-uploading the exact same CSV returns its saved report without adding duplicate items.</p>
                <label className="file-picker">CSV file<input name="file" type="file" accept=".csv,text/csv" required /></label>
                <button className="primary-button module-submit" disabled={busy}>Import items</button>
              </form>
              {report && (
                <section className="import-report">
                  <h2>Import report · {report.status.toLowerCase()}</h2>
                  {report.failureMessage && <div className="module-error" role="alert">{report.failureMessage}</div>}
                  <div className="report-stats">
                    <span><strong>{report.totalRows}</strong>Data rows</span>
                    <span><strong>{report.rows.filter((row) => row.status === 'loaded').length}</strong>Loaded</span>
                    <span><strong>{report.rows.filter((row) => row.status === 'corrected').length}</strong>Corrected</span>
                    <span><strong>{report.failedRows}</strong>Skipped</span>
                  </div>
                  {report.rows.length > 0 && <div className="module-table-wrap"><table className="module-table"><thead><tr><th>CSV row</th><th>SKU</th><th>Result</th><th>Details</th></tr></thead><tbody>{report.rows.map((row) => <tr key={row.row}><td>{row.row}</td><td>{row.sku || '—'}</td><td>{row.status}</td><td>{row.reason ?? (row.corrections.length ? row.corrections.join(', ') : '—')}</td></tr>)}</tbody></table></div>}
                </section>
              )}
            </section>
          )}

          {page === 'receiving' && (
            <section className="inventory-stack">
              {session.user.role !== 'VIEWER' && (
                <PurchaseOrderForm
                  items={items}
                  busy={busy}
                  onSubmit={(event) => submit(event, async (form) => {
                    const itemIds = form.getAll('itemId').map(String)
                    const quantities = form.getAll('orderedQty').map(Number)
                    const costs = form.getAll('unitCost').map((value) => String(value).trim())
                    const lines = itemIds.map((itemId, index) => ({
                      itemId,
                      orderedQty: quantities[index]!,
                      ...(costs[index] ? { unitCost: Number(costs[index]) } : {}),
                    }))
                    await createPurchaseOrder(session.token, {
                      orderNumber: String(form.get('orderNumber') ?? '').trim(),
                      supplierName: String(form.get('supplierName') ?? '').trim(),
                      lines,
                    })
                    return 'Purchase order created.'
                  })}
                />
              )}
              {orders.map((order) => (
                <article className="operation-card" key={order.id}>
                  <div className="operation-card-heading">
                    <div><strong>{order.orderNumber}</strong><span>{order.supplierName} · {displayDate(order.createdAt)}</span></div>
                    <span className="table-role">{order.status.replaceAll('_', ' ')}</span>
                  </div>
                  <div className="module-table-wrap">
                    <table className="module-table"><thead><tr><th>Item</th><th>Ordered</th><th>Received</th><th>Outstanding</th></tr></thead><tbody>{order.lines.map((line) => <tr key={line.id}><td><strong>{line.item.name}</strong><small>{line.item.sku}</small></td><td>{line.orderedQty} {line.item.unit}</td><td>{line.receivedQty} {line.item.unit}</td><td>{Math.max(0, Number(line.orderedQty) - Number(line.receivedQty)).toFixed(3)} {line.item.unit}</td></tr>)}</tbody></table>
                  </div>
                  {order.status !== 'RECEIVED' && order.status !== 'CANCELLED' && (
                    <form className="receipt-form" onSubmit={(event) => submit(event, async (form) => {
                      const lines = order.lines.map((line) => ({
                        purchaseOrderLineId: line.id,
                        quantity: Number(form.get(`receive-${line.id}`) ?? 0),
                      })).filter((line) => line.quantity > 0)
                      if (lines.length === 0) throw new Error('Enter at least one quantity to receive.')
                      await receivePurchaseOrder(session.token, {
                        purchaseOrderId: order.id,
                        siteId: String(form.get('siteId') ?? ''),
                        reference: String(form.get('reference') ?? '').trim(),
                        lines,
                      })
                      return `Goods received for ${order.orderNumber}.`
                    })}>
                      <strong>Receive delivery</strong>
                      <div className="inventory-form-grid inventory-form-three">
                        <label>Destination site<select name="siteId" required defaultValue=""><option value="" disabled>Select site</option>{sites.filter((site) => site.isActive).map((site) => <option key={site.id} value={site.id}>{site.name} ({site.code})</option>)}</select></label>
                        <label>Receipt reference<input name="reference" maxLength={100} /></label>
                        {order.lines.map((line) => <label key={line.id}>Receive {line.item.sku} (max {Math.max(0, Number(line.orderedQty) - Number(line.receivedQty)).toFixed(3)})<input name={`receive-${line.id}`} type="number" min="0" max={Math.max(0, Number(line.orderedQty) - Number(line.receivedQty))} step="0.001" defaultValue="0" /></label>)}
                      </div>
                      <button className="small-button" disabled={busy}>Post receipt</button>
                    </form>
                  )}
                  {canManageCatalog && ['OPEN', 'PARTIALLY_RECEIVED'].includes(order.status) && (
                    <button
                      className="small-button small-button-muted"
                      disabled={actionId === order.id}
                      onClick={() => runAction(
                        order.id,
                        () => cancelPurchaseOrder(session.token, order.id).then(() => undefined),
                        `Purchase order ${order.orderNumber} cancelled.`,
                      )}
                    >
                      Cancel order
                    </button>
                  )}
                </article>
              ))}
              {orders.length === 0 && <div className="module-empty">No purchase orders created.</div>}
            </section>
          )}

          {page === 'transfers' && (
            <section className="inventory-stack">
              {session.user.role !== 'VIEWER' && (
                <form className="module-form" onSubmit={(event) => submit(event, async (form) => {
                  const itemIds = form.getAll('itemId').map(String).filter(Boolean)
                  const quantities = form.getAll('quantity').map(Number)
                  await createTransfer(session.token, {
                    reference: String(form.get('reference') ?? '').trim(),
                    sourceSiteId: String(form.get('sourceSiteId') ?? ''),
                    destinationSiteId: String(form.get('destinationSiteId') ?? ''),
                    lines: itemIds.map((itemId, index) => ({
                      itemId,
                      quantity: quantities[index]!,
                    })),
                  })
                  return 'Transfer draft created.'
                })}>
                  <h2>Create a transfer</h2>
                  <div className="inventory-form-grid inventory-form-four">
                    <label>Reference<input name="reference" placeholder="e.g. TR-2026-001" required /></label>
                    <label>From site<select name="sourceSiteId" required defaultValue=""><option value="" disabled>Select site</option>{sites.filter((site) => site.isActive).map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}</select></label>
                    <label>To site<select name="destinationSiteId" required defaultValue=""><option value="" disabled>Select site</option>{sites.filter((site) => site.isActive).map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}</select></label>
                  </div>
                  <TransferItemLines items={items} />
                  <button className="primary-button module-submit" disabled={busy || items.length === 0}>Create draft</button>
                </form>
              )}
              {transfers.map((transfer) => (
                <article className="operation-card" key={transfer.id}>
                  <div className="operation-card-heading">
                    <div><strong>{transfer.reference}</strong><span>{transfer.sourceSite.code} → {transfer.destinationSite.code} · {displayDate(transfer.createdAt)}</span></div>
                    <span className="table-role">{transfer.status.replaceAll('_', ' ')}</span>
                  </div>
                  <div className="transfer-lines">{transfer.lines.map((line) => <div key={line.id}><span>{line.item.name} <small>{line.item.sku}</small></span><span>{['IN_TRANSIT', 'PARTIALLY_RECEIVED'].includes(transfer.status) && <>{line.inTransitQty} {line.item.unit} in transit · </>}{line.receivedQty} / {line.quantity} {line.item.unit} received</span></div>)}</div>
                  {transfer.status === 'DRAFT' && (
                    <button className="small-button" disabled={actionId === transfer.id} onClick={() => runAction(transfer.id, () => dispatchTransfer(session.token, transfer.id).then(() => undefined), `Transfer ${transfer.reference} dispatched.`)}>Dispatch</button>
                  )}
                  {['IN_TRANSIT', 'PARTIALLY_RECEIVED'].includes(transfer.status) && (
                    <form className="receipt-form" onSubmit={(event) => submit(event, async (form) => {
                      const lines = transfer.lines.map((line) => ({
                        transferLineId: line.id,
                        quantity: Number(form.get(`transfer-${line.id}`) ?? 0),
                      })).filter((line) => line.quantity > 0)
                      if (lines.length === 0) throw new Error('Enter at least one quantity to receive.')
                      await receiveTransfer(session.token, transfer.id, lines)
                      return `Transfer ${transfer.reference} receipt recorded.`
                    })}>
                      <strong>Receive at {transfer.destinationSite.name}</strong>
                      <div className="inventory-form-grid inventory-form-three">
                        {transfer.lines.filter((line) => Number(line.quantity) > Number(line.receivedQty)).map((line) => <label key={line.id}>{line.item.name} (remaining {Math.max(0, Number(line.quantity) - Number(line.receivedQty)).toFixed(3)})<input name={`transfer-${line.id}`} type="number" min="0" max={Math.max(0, Number(line.quantity) - Number(line.receivedQty))} step="0.001" defaultValue="0" /></label>)}
                      </div>
                      <button className="small-button" disabled={busy}>Record received quantities</button>
                    </form>
                  )}
                </article>
              ))}
              {transfers.length === 0 && <div className="module-empty">No transfers created.</div>}
            </section>
          )}

          {page === 'counts' && (
            <section className="inventory-stack">
              {session.user.role !== 'VIEWER' && items.length > 0 && sites.some((site) => site.isActive) && (
                <form className="module-form" onSubmit={(event) => submit(event, async (form) => {
                  const lines = items.filter((item) => item.isActive !== false).map((item) => ({
                    itemId: item.id,
                    countedQty: String(form.get(`count-${item.id}`) ?? '').trim(),
                  })).filter((line) => line.countedQty !== '').map((line) => ({
                    itemId: line.itemId,
                    countedQty: Number(line.countedQty),
                  }))
                  if (lines.length === 0) throw new Error('Enter counted quantity for at least one item.')
                  await createStockCount(session.token, {
                    reference: String(form.get('reference') ?? '').trim(),
                    siteId: String(form.get('siteId') ?? ''),
                    lines,
                  })
                  return 'Stock count saved. Counts with a variance are pending approval; counts without a variance are complete.'
                })}>
                  <h2>Start a physical count</h2>
                  <div className="inventory-form-grid inventory-form-three">
                    <label>Reference<input name="reference" placeholder="e.g. COUNT-2026-001" required /></label>
                    <label>Site<select name="siteId" required defaultValue=""><option value="" disabled>Select site</option>{sites.filter((site) => site.isActive).map((site) => <option key={site.id} value={site.id}>{site.name} ({site.code})</option>)}</select></label>
                  </div>
                  <div className="count-entry-list">
                    {items.filter((item) => item.isActive !== false).map((item) => (
                      <label key={item.id}><span><strong>{item.name}</strong><small>{item.sku} · {item.unit}</small></span><input name={`count-${item.id}`} type="number" min="0" step="0.001" placeholder="Counted quantity" /></label>
                    ))}
                  </div>
                  <button className="primary-button module-submit" disabled={busy}>Save count draft</button>
                </form>
              )}
              {counts.map((count) => (
                <StockCountCard
                  key={count.id}
                  count={count}
                  busy={actionId === count.id}
                  canApprove={canApproveCount}
                  onAction={(action) => runAction(count.id, () => updateStockCountStatus(session.token, count.id, action).then(() => undefined), `Stock count ${count.reference} ${action}ed.`)}
                />
              ))}
              {counts.length === 0 && <div className="module-empty">No stock counts created.</div>}
            </section>
          )}
        </>
      )}
    </section>
  )
}

function PurchaseOrderForm({
  items,
  busy,
  onSubmit,
}: {
  items: InventoryItem[]
  busy: boolean
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
}) {
  const [lineRows, setLineRows] = useState([0])

  return (
    <form className="module-form" onSubmit={onSubmit}>
      <h2>Create a purchase order</h2>
      <div className="inventory-form-grid inventory-form-three">
        <label>Order number<input name="orderNumber" minLength={2} maxLength={60} required /></label>
        <label>Supplier<input name="supplierName" minLength={2} maxLength={160} required /></label>
      </div>
      {lineRows.map((row, index) => (
        <div className="purchase-order-line" key={row}>
          <label>Item<select name="itemId" required defaultValue=""><option value="" disabled>Select item</option>{items.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.sku}</option>)}</select></label>
          <label>Quantity<input name="orderedQty" type="number" min="0.001" step="0.001" required /></label>
          <label>Unit cost<input name="unitCost" type="number" min="0" step="0.0001" /></label>
          {index > 0 && <button className="small-button small-button-muted" type="button" onClick={() => setLineRows((rows) => rows.filter((entry) => entry !== row))}>Remove line</button>}
        </div>
      ))}
      <button className="small-button add-line-button" type="button" onClick={() => setLineRows((rows) => [...rows, Math.max(0, ...rows) + 1])}>Add another item</button>
      <button className="primary-button module-submit" disabled={busy || items.length === 0}>Create purchase order</button>
    </form>
  )
}

function TransferItemLines({ items }: { items: InventoryItem[] }) {
  const [lineRows, setLineRows] = useState([0])

  return (
    <div className="transfer-create-lines">
      {lineRows.map((row, index) => (
        <div className="purchase-order-line" key={row}>
          <label>Item<select name="itemId" required defaultValue=""><option value="" disabled>Select item</option>{items.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.sku}</option>)}</select></label>
          <label>Quantity<input name="quantity" type="number" min="0.001" step="0.001" required /></label>
          {index > 0 && <button className="small-button small-button-muted" type="button" onClick={() => setLineRows((rows) => rows.filter((entry) => entry !== row))}>Remove line</button>}
        </div>
      ))}
      <button className="small-button add-line-button" type="button" onClick={() => setLineRows((rows) => [...rows, Math.max(0, ...rows) + 1])}>Add another item</button>
    </div>
  )
}

function StockCountCard({
  count,
  busy,
  canApprove,
  onAction,
}: {
  count: StockCountRecord
  busy: boolean
  canApprove: boolean
  onAction: (action: 'submit' | 'approve' | 'reject') => void
}) {
  return (
    <article className="operation-card">
      <div className="operation-card-heading">
        <div><strong>{count.reference}</strong><span>{count.site.name} · {displayDate(count.createdAt)}</span></div>
        <span className="table-role">{count.status}</span>
      </div>
      <div className="module-table-wrap">
        <table className="module-table"><thead><tr><th>Item</th><th>System quantity at count start</th><th>Physical count</th><th>Variance</th></tr></thead><tbody>
          {count.lines.map((line) => {
            const variance = Number(line.countedQty) - Number(line.expectedQty)
            return <tr key={line.id}><td><strong>{line.item.name}</strong><small>{line.item.sku}</small></td><td>{line.expectedQty} {line.item.unit}</td><td>{line.countedQty} {line.item.unit}</td><td>{variance > 0 ? '+' : ''}{variance.toFixed(3)} {line.item.unit}</td></tr>
          })}
        </tbody></table>
      </div>
      <div className="operation-actions">
        {count.status === 'DRAFT' && <button className="small-button" disabled={busy} onClick={() => onAction('submit')}>Submit for approval</button>}
        {count.status === 'SUBMITTED' && canApprove && <><button className="small-button" disabled={busy} onClick={() => onAction('approve')}>Approve & reconcile</button><button className="small-button small-button-muted" disabled={busy} onClick={() => onAction('reject')}>Reject</button></>}
      </div>
    </article>
  )
}
