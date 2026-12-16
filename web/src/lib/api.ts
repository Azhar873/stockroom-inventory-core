export type UserProfile = {
  id: string
  name: string
  email: string
  role: string
}

export type CompanyProfile = {
  id: string
  name: string
  code: string
}

export type WorkspaceSession = {
  token: string
  user: UserProfile
  company: CompanyProfile
}

export type DatabaseStatus = {
  database: string
  companyCount: number
}

export type Member = {
  id: string
  membershipId: string
  name: string
  email: string
  role: string
  isActive: boolean
  siteIds: string[]
  createdAt: string
}

export type Organisation = {
  id: string
  name: string
  code: string
  createdAt: string
}

export type Site = {
  id: string
  name: string
  code: string
  address: string | null
  isActive: boolean
}

export type InventoryItem = {
  id: string
  sku: string
  name: string
  unit: string
  description?: string | null
  barcode?: string | null
  categoryId?: string | null
  category?: { id: string; name: string } | null
  unitId?: string | null
  unitDefinition?: { id: string; name: string; symbol: string } | null
  isActive?: boolean
}

export type Category = {
  id: string
  name: string
  isActive: boolean
}

export type UnitDefinition = {
  id: string
  name: string
  symbol: string
  isActive: boolean
}

export type UnitConversionDefinition = {
  id: string
  factor: string
  fromUnit: Pick<UnitDefinition, 'id' | 'name' | 'symbol'>
  toUnit: Pick<UnitDefinition, 'id' | 'name' | 'symbol'>
}

export type PurchaseOrderLine = {
  id: string
  itemId: string
  orderedQty: string
  receivedQty: string
  unitCost: string | null
  item: InventoryItem
}

export type PurchaseOrder = {
  id: string
  orderNumber: string
  supplierName: string
  status: string
  createdAt: string
  lines: PurchaseOrderLine[]
}

export type TransferLine = {
  id: string
  itemId: string
  quantity: string
  receivedQty: string
  inTransitQty: string
  item: InventoryItem
}

export type StockTransfer = {
  id: string
  reference: string
  status: string
  createdAt: string
  sourceSite: Pick<Site, 'id' | 'name' | 'code'>
  destinationSite: Pick<Site, 'id' | 'name' | 'code'>
  lines: TransferLine[]
}

export type StockCountLine = {
  id: string
  itemId: string
  expectedQty: string
  countedQty: string
  item: InventoryItem
}

export type StockCountRecord = {
  id: string
  reference: string
  status: string
  createdAt: string
  site: Pick<Site, 'id' | 'name' | 'code'>
  lines: StockCountLine[]
}

export type ImportReport = {
  id: string
  status: 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'FAILED'
  totalRows: number
  importedRows: number
  failedRows: number
  failureMessage: string | null
  rows: Array<{
    row: number
    sku: string
    status: 'loaded' | 'corrected' | 'skipped'
    corrections: string[]
    reason: string | null
  }>
}

export type StockMovement = {
  id: string
  movementType: string
  direction: string
  quantity: string
  notes: string | null
  createdAt: string
  site: Pick<Site, 'id' | 'name' | 'code'>
  item: InventoryItem
  performedBy: { id: string; name: string } | null
}

export type StockLevel = {
  quantity: string
  site: Pick<Site, 'id' | 'name' | 'code'>
  item: Pick<InventoryItem, 'id' | 'sku' | 'name' | 'unit'>
}

export type AuditEntry = {
  id: string
  action: string
  entityType: string
  entityId: string | null
  summary: string | null
  createdAt: string
  actor: { id: string; name: string; email: string } | null
}

export type RoleDefinition = {
  name: string
  permissions: string[]
}

export type WorkspacePage =
  | 'overview'
  | 'users'
  | 'organisation'
  | 'sites'
  | 'ledger'
  | 'audit'
  | 'items'
  | 'categories'
  | 'units'
  | 'imports'
  | 'receiving'
  | 'transfers'
  | 'counts'


export class ApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}


export const API_BASE_URL = (
  import.meta.env.VITE_API_URL || 'http://localhost:4000'
).replace(/\/+$/, '')

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function request(
  path: string,
  options: RequestInit = {},
  token?: string,
): Promise<Record<string, unknown>> {
  const headers = new Headers(options.headers)
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  if (token) headers.set('Authorization', `Bearer ${token}`)

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { ...options, headers })
  } catch {
    throw new Error(
      `Could not connect to the API at ${API_BASE_URL}. Make sure the API server is running.`,
    )
  }

  let body: unknown
  try {
    body = await response.json()
  } catch {
    throw new Error('The API returned an unreadable response.')
  }

  if (!isRecord(body)) {
    throw new Error('The API returned an unexpected response.')
  }

  if (!response.ok) {
    const message =
      typeof body.message === 'string'
        ? body.message
        : `Request failed with status ${response.status}.`
    throw new ApiError(message, response.status)
  }

  return body
}

function readString(record: Record<string, unknown>, key: string) {
  const value = record[key]
  if (typeof value !== 'string') {
    throw new Error('The API returned an incomplete account profile.')
  }
  return value
}

function readArray(
  record: Record<string, unknown>,
  key: string,
): Record<string, unknown>[] {
  const value = record[key]
  if (!Array.isArray(value) || !value.every(isRecord)) {
    throw new Error('The API returned an unexpected list response.')
  }
  return value
}

function readNullableString(record: Record<string, unknown>, key: string) {
  const value = record[key]
  if (value === null || typeof value === 'string') return value
  throw new Error('The API returned incomplete information.')
}

function readBoolean(record: Record<string, unknown>, key: string) {
  const value = record[key]
  if (typeof value !== 'boolean') {
    throw new Error('The API returned incomplete information.')
  }
  return value
}

function readStringArray(record: Record<string, unknown>, key: string) {
  const value = record[key]
  if (!Array.isArray(value)) {
    throw new Error('The API returned incomplete site access details.')
  }
  const entries = value.filter(
    (entry): entry is string => typeof entry === 'string',
  )
  if (entries.length !== value.length) {
    throw new Error('The API returned incomplete site access details.')
  }
  return entries
}

function readMember(value: Record<string, unknown>): Member {
  return {
    id: readString(value, 'id'),
    membershipId: readString(value, 'membershipId'),
    name: readString(value, 'name'),
    email: readString(value, 'email'),
    role: readString(value, 'role'),
    isActive: readBoolean(value, 'isActive'),
    siteIds: readStringArray(value, 'siteIds'),
    createdAt: readString(value, 'createdAt'),
  }
}

function readSite(value: Record<string, unknown>): Site {
  return {
    id: readString(value, 'id'),
    name: readString(value, 'name'),
    code: readString(value, 'code'),
    address: readNullableString(value, 'address'),
    isActive: readBoolean(value, 'isActive'),
  }
}

function readItem(value: Record<string, unknown>): InventoryItem {
  const item: InventoryItem = {
    id: readString(value, 'id'),
    sku: readString(value, 'sku'),
    name: readString(value, 'name'),
    unit: readString(value, 'unit'),
  }
  if ('isActive' in value) item.isActive = readBoolean(value, 'isActive')
  if ('description' in value) item.description = readNullableString(value, 'description')
  if ('barcode' in value) item.barcode = readNullableString(value, 'barcode')
  if ('categoryId' in value) item.categoryId = readNullableString(value, 'categoryId')
  if ('unitId' in value) item.unitId = readNullableString(value, 'unitId')
  if ('category' in value) {
    const category = value.category
    if (category !== null && !isRecord(category)) {
      throw new Error('The API returned an invalid item category.')
    }
    item.category = category === null
      ? null
      : { id: readString(category, 'id'), name: readString(category, 'name') }
  }
  if ('unitDefinition' in value) {
    const unit = value.unitDefinition
    if (unit !== null && !isRecord(unit)) {
      throw new Error('The API returned an invalid item unit.')
    }
    item.unitDefinition = unit === null
      ? null
      : {
          id: readString(unit, 'id'),
          name: readString(unit, 'name'),
          symbol: readString(unit, 'symbol'),
        }
  }
  return item
}

function readOrganisation(value: unknown): Organisation {
  if (!isRecord(value)) {
    throw new Error('The API returned incomplete organisation details.')
  }
  return {
    id: readString(value, 'id'),
    name: readString(value, 'name'),
    code: readString(value, 'code'),
    createdAt: readString(value, 'createdAt'),
  }
}

function readProfile(value: unknown): UserProfile {
  if (!isRecord(value)) {
    throw new Error('The API returned an incomplete account profile.')
  }

  return {
    id: readString(value, 'id'),
    name: readString(value, 'name'),
    email: readString(value, 'email'),
    role: readString(value, 'role'),
  }
}

function readCompany(value: unknown): CompanyProfile {
  if (!isRecord(value)) {
    throw new Error('The API returned incomplete organisation details.')
  }

  return {
    id: readString(value, 'id'),
    name: readString(value, 'name'),
    code: readString(value, 'code'),
  }
}

function readSession(body: Record<string, unknown>): WorkspaceSession {
  return {
    token: readString(body, 'token'),
    user: readProfile(body.user),
    company: readCompany(body.company),
  }
}

export async function register(input: {
  companyName: string
  companyCode: string
  name: string
  email: string
  password: string
}) {
  const body = await request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  return readSession(body)
}

export async function login(input: {
  email: string
  password: string
  companyCode?: string
}) {
  const body = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  return readSession(body)
}

export async function getProfile(token: string) {
  const body = await request('/api/auth/me', {}, token)
  return {
    user: readProfile(body.user),
    company: readCompany(body.company),
  }
}

export async function logout(token: string) {
  const body = await request(
    '/api/auth/logout',
    { method: 'POST' },
    token,
  )

  if (body.success !== true) {
    throw new Error(
      typeof body.message === 'string' ? body.message : 'Sign out failed.',
    )
  }
}

export async function getDatabaseStatus(): Promise<DatabaseStatus> {
  const body = await request('/api/db-check')
  if (typeof body.database !== 'string' || typeof body.companyCount !== 'number') {
    throw new Error('The API returned incomplete database status.')
  }

  return {
    database: body.database,
    companyCount: body.companyCount,
  }
}

export async function getMembers(token: string): Promise<Member[]> {
  const body = await request('/api/users', {}, token)
  return readArray(body, 'users').map(readMember)
}

export async function getRoles(token: string): Promise<RoleDefinition[]> {
  const body = await request('/api/roles', {}, token)
  return readArray(body, 'roles').map((role) => {
    const permissions = role.permissions
    if (!Array.isArray(permissions) || !permissions.every(
      (permission): permission is string => typeof permission === 'string',
    )) {
      throw new Error('The API returned an invalid role definition.')
    }
    return {
      name: readString(role, 'name'),
      permissions,
    }
  })
}

export async function createMember(
  token: string,
  input: {
    name: string
    email: string
    password?: string
    role: string
    siteIds: string[]
  },
): Promise<Member> {
  const body = await request(
    '/api/users',
    { method: 'POST', body: JSON.stringify(input) },
    token,
  )
  if (!isRecord(body.user)) {
    throw new Error('The API did not return the created user.')
  }
  return readMember(body.user)
}

export async function updateMember(
  token: string,
  membershipId: string,
  input: {
    name?: string
    email?: string
    role?: string
    isActive?: boolean
    siteIds?: string[]
  },
): Promise<Member> {
  const body = await request(
    `/api/users/${encodeURIComponent(membershipId)}`,
    { method: 'PATCH', body: JSON.stringify(input) },
    token,
  )
  if (!isRecord(body.user)) {
    throw new Error('The API did not return the updated user.')
  }
  return readMember(body.user)
}

export async function getOrganisation(token: string): Promise<Organisation> {
  const body = await request('/api/organizations/current', {}, token)
  return readOrganisation(body.company)
}

export async function updateOrganisation(token: string, name: string) {
  const body = await request(
    '/api/organizations/current',
    { method: 'PATCH', body: JSON.stringify({ name }) },
    token,
  )
  return readOrganisation(body.company)
}

export async function getSites(token: string): Promise<Site[]> {
  const body = await request('/api/sites', {}, token)
  return readArray(body, 'sites').map(readSite)
}

export async function createSite(
  token: string,
  input: { name: string; code: string; address?: string },
): Promise<Site> {
  const body = await request(
    '/api/sites',
    { method: 'POST', body: JSON.stringify(input) },
    token,
  )
  if (!isRecord(body.site)) {
    throw new Error('The API did not return the created site.')
  }
  return readSite(body.site)
}

export async function updateSite(
  token: string,
  siteId: string,
  input: { name?: string; code?: string; address?: string | null; isActive?: boolean },
): Promise<Site> {
  const body = await request(
    `/api/sites/${encodeURIComponent(siteId)}`,
    { method: 'PATCH', body: JSON.stringify(input) },
    token,
  )
  if (!isRecord(body.site)) {
    throw new Error('The API did not return the updated site.')
  }
  return readSite(body.site)
}

export async function getLedger(token: string): Promise<StockMovement[]> {
  const body = await request('/api/ledger?limit=100', {}, token)
  return readArray(body, 'movements').map((value) => {
    if (!isRecord(value.site) || !isRecord(value.item)) {
      throw new Error('The API returned an incomplete stock movement.')
    }

    export async function getStockLevels(token: string): Promise<StockLevel[]> {
      const body = await request('/api/stock-levels', {}, token)
      return readArray(body, 'stockLevels').map((value) => {
        if (!isRecord(value.site) || !isRecord(value.item)) {
          throw new Error('The API returned an incomplete stock level.')
        }
        return {
          quantity: String(value.quantity),
          site: readSiteSummary(value.site),
          item: {
            id: readString(value.item, 'id'),
            sku: readString(value.item, 'sku'),
            name: readString(value.item, 'name'),
            unit: readString(value.item, 'unit'),
          },
        }
      })
    }

    const performer = value.performedBy
    if (performer !== null && !isRecord(performer)) {
      throw new Error('The API returned an incomplete stock movement.')
    }

    return {
      id: readString(value, 'id'),
      movementType: readString(value, 'movementType'),
      direction: readString(value, 'direction'),
      quantity: String(value.quantity),
      notes: readNullableString(value, 'notes'),
      createdAt: readString(value, 'createdAt'),
      site: {
        id: readString(value.site, 'id'),
        name: readString(value.site, 'name'),
        code: readString(value.site, 'code'),
      },
      item: readItem(value.item),
      performedBy:
        performer === null
          ? null
          : {
              id: readString(performer, 'id'),
              name: readString(performer, 'name'),
            },
    }
  })
}

export async function createMovement(
  token: string,
  input: {
    siteId: string
    itemId: string
    movementType: string
    direction: string
    quantity: number
    notes?: string
    idempotencyKey: string
  },
) {
  const body = await request(
    '/api/ledger',
    { method: 'POST', body: JSON.stringify(input) },
    token,
  )
  if (!isRecord(body.movement)) {
    throw new Error('The API did not return the recorded movement.')
  }
  return body.movement
}

export async function getAuditEntries(token: string): Promise<AuditEntry[]> {
  const body = await request('/api/audit-logs?limit=100', {}, token)
  return readArray(body, 'logs').map((value) => {
    const actor = value.actor
    if (actor !== null && !isRecord(actor)) {
      throw new Error('The API returned an incomplete audit entry.')
    }
    return {
      id: readString(value, 'id'),
      action: readString(value, 'action'),
      entityType: readString(value, 'entityType'),
      entityId: readNullableString(value, 'entityId'),
      summary: readNullableString(value, 'summary'),
      createdAt: readString(value, 'createdAt'),
      actor:
        actor === null
          ? null
          : {
              id: readString(actor, 'id'),
              name: readString(actor, 'name'),
              email: readString(actor, 'email'),
            },
    }
  })
}

function readCategory(value: Record<string, unknown>): Category {
  return {
    id: readString(value, 'id'),
    name: readString(value, 'name'),
    isActive: readBoolean(value, 'isActive'),
  }
}

function readUnit(value: Record<string, unknown>): UnitDefinition {
  return {
    id: readString(value, 'id'),
    name: readString(value, 'name'),
    symbol: readString(value, 'symbol'),
    isActive: readBoolean(value, 'isActive'),
  }
}

function readSiteSummary(value: unknown): Pick<Site, 'id' | 'name' | 'code'> {
  if (!isRecord(value)) throw new Error('The API returned an incomplete site.')
  return {
    id: readString(value, 'id'),
    name: readString(value, 'name'),
    code: readString(value, 'code'),
  }
}

export async function getCategories(token: string): Promise<Category[]> {
  const body = await request('/api/categories', {}, token)
  return readArray(body, 'categories').map(readCategory)
}

export async function createCategory(token: string, name: string) {
  const body = await request(
    '/api/categories',
    { method: 'POST', body: JSON.stringify({ name }) },
    token,
  )
  if (!isRecord(body.category)) throw new Error('The API did not return the category.')
  return readCategory(body.category)
}

export async function updateCategory(
  token: string,
  categoryId: string,
  input: { name?: string; isActive?: boolean },
) {
  const body = await request(
    `/api/categories/${encodeURIComponent(categoryId)}`,
    { method: 'PATCH', body: JSON.stringify(input) },
    token,
  )
  if (!isRecord(body.category)) throw new Error('The API did not return the category.')
  return readCategory(body.category)
}

export async function getUnits(token: string): Promise<{
  units: UnitDefinition[]
  conversions: UnitConversionDefinition[]
}> {
  const body = await request('/api/units', {}, token)
  const conversions = readArray(body, 'conversions').map((entry) => {
    if (!isRecord(entry.fromUnit) || !isRecord(entry.toUnit)) {
      throw new Error('The API returned an incomplete unit conversion.')
    }
    return {
      id: readString(entry, 'id'),
      factor: String(entry.factor),
      fromUnit: {
        id: readString(entry.fromUnit, 'id'),
        name: readString(entry.fromUnit, 'name'),
        symbol: readString(entry.fromUnit, 'symbol'),
      },
      toUnit: {
        id: readString(entry.toUnit, 'id'),
        name: readString(entry.toUnit, 'name'),
        symbol: readString(entry.toUnit, 'symbol'),
      },
    }
  })
  return { units: readArray(body, 'units').map(readUnit), conversions }
}

export async function createUnit(
  token: string,
  input: { name: string; symbol: string },
) {
  const body = await request(
    '/api/units',
    { method: 'POST', body: JSON.stringify(input) },
    token,
  )
  if (!isRecord(body.unit)) throw new Error('The API did not return the unit.')
  return readUnit(body.unit)
}

export async function updateUnit(
  token: string,
  unitId: string,
  input: { name?: string; symbol?: string; isActive?: boolean },
) {
  const body = await request(
    `/api/units/${encodeURIComponent(unitId)}`,
    { method: 'PATCH', body: JSON.stringify(input) },
    token,
  )
  if (!isRecord(body.unit)) throw new Error('The API did not return the unit.')
  return readUnit(body.unit)
}

export async function createUnitConversion(
  token: string,
  input: { fromUnitId: string; toUnitId: string; factor: number },
) {
  return request(
    '/api/units/conversions',
    { method: 'POST', body: JSON.stringify(input) },
    token,
  )
}

export async function convertUnit(
  token: string,
  input: { fromUnitId: string; toUnitId: string; quantity: number },
): Promise<{ quantity: number; fromSymbol: string; toSymbol: string }> {
  const body = await request(
    '/api/units/convert',
    { method: 'POST', body: JSON.stringify(input) },
    token,
  )
  if (
    typeof body.quantity !== 'number' ||
    typeof body.fromSymbol !== 'string' ||
    typeof body.toSymbol !== 'string'
  ) {
    throw new Error('The API returned an invalid conversion result.')
  }
  return {
    quantity: body.quantity,
    fromSymbol: body.fromSymbol,
    toSymbol: body.toSymbol,
  }
}

export async function getItems(
  token: string,
  options: { search?: string; includeInactive?: boolean } = {},
): Promise<InventoryItem[]> {
  const query = new URLSearchParams({ limit: '100' })
  if (options.search) query.set('search', options.search)
  if (options.includeInactive) query.set('active', 'false')
  const body = await request(`/api/items?${query.toString()}`, {}, token)
  return readArray(body, 'items').map(readItem)
}

export async function createItem(
  token: string,
  input: {
    sku: string
    name: string
    description?: string
    barcode?: string
    unit: string
    categoryId?: string
    unitId?: string
  },
) {
  const body = await request(
    '/api/items',
    { method: 'POST', body: JSON.stringify(input) },
    token,
  )
  if (!isRecord(body.item)) throw new Error('The API did not return the item.')
  return readItem(body.item)
}

export async function updateItem(
  token: string,
  itemId: string,
  input: {
    sku?: string
    name?: string
    description?: string | null
    barcode?: string | null
    unit?: string
    categoryId?: string | null
    unitId?: string | null
    isActive?: boolean
  },
) {
  const body = await request(
    `/api/items/${encodeURIComponent(itemId)}`,
    { method: 'PATCH', body: JSON.stringify(input) },
    token,
  )
  if (!isRecord(body.item)) throw new Error('The API did not return the item.')
  return readItem(body.item)
}

export async function importItemsCsv(
  token: string,
  fileName: string,
  csvContent: string,
): Promise<ImportReport> {
  const body = await request(
    '/api/imports/items',
    { method: 'POST', body: JSON.stringify({ fileName, csvContent }) },
    token,
  )
  if (!isRecord(body.report)) throw new Error('The API did not return an import report.')
  return readImportReport(body.report)
}

export async function getItemImportReport(
  token: string,
  importId: string,
): Promise<ImportReport> {
  const body = await request(
    `/api/imports/items/${encodeURIComponent(importId)}`,
    {},
    token,
  )
  if (!isRecord(body.report)) throw new Error('The API did not return an import report.')
  return readImportReport(body.report)
}

function readImportReport(value: Record<string, unknown>): ImportReport {
  const status = readString(value, 'status')
  if (
    status !== 'QUEUED' &&
    status !== 'PROCESSING' &&
    status !== 'COMPLETED' &&
    status !== 'FAILED'
  ) {
    throw new Error('The API returned an invalid import status.')
  }
  const rows = value.rows
  if (!Array.isArray(rows) || !rows.every(isRecord)) {
    throw new Error('The API returned an invalid row report.')
  }
  return {
    id: readString(value, 'id'),
    status,
    totalRows: Number(value.totalRows),
    importedRows: Number(value.importedRows),
    failedRows: Number(value.failedRows),
    failureMessage: readNullableString(value, 'failureMessage'),
    rows: rows.map((row) => {
      const rowStatus = readString(row, 'status')
      if (rowStatus !== 'loaded' && rowStatus !== 'corrected' && rowStatus !== 'skipped') {
        throw new Error('The API returned an invalid row status.')
      }
      const corrections = row.corrections
      if (!Array.isArray(corrections) || !corrections.every(
        (correction): correction is string => typeof correction === 'string',
      )) {
        throw new Error('The API returned invalid row corrections.')
      }
      return {
        row: Number(row.row),
        sku: readString(row, 'sku'),
        status: rowStatus,
        corrections,
        reason: readNullableString(row, 'reason'),
      }
    }),
  }
}

export async function createPurchaseOrder(
  token: string,
  input: {
    orderNumber: string
    supplierName: string
    lines: Array<{ itemId: string; orderedQty: number; unitCost?: number }>
  },
) {
  return request(
    '/api/purchase-orders',
    { method: 'POST', body: JSON.stringify(input) },
    token,
  )
}

export async function cancelPurchaseOrder(token: string, orderId: string) {
  return request(
    `/api/purchase-orders/${encodeURIComponent(orderId)}/cancel`,
    { method: 'POST' },
    token,
  )
}

export async function getPurchaseOrders(token: string): Promise<PurchaseOrder[]> {
  const body = await request('/api/purchase-orders', {}, token)
  return readArray(body, 'purchaseOrders').map((order) => {
    const lines = readArray(order, 'lines').map((line) => {
      if (!isRecord(line.item)) throw new Error('The API returned an incomplete purchase order.')
      return {
        id: readString(line, 'id'),
        itemId: readString(line, 'itemId'),
        orderedQty: String(line.orderedQty),
        receivedQty: String(line.receivedQty),
        unitCost: line.unitCost === null ? null : String(line.unitCost),
        item: readItem(line.item),
      }
    })
    return {
      id: readString(order, 'id'),
      orderNumber: readString(order, 'orderNumber'),
      supplierName: readString(order, 'supplierName'),
      status: readString(order, 'status'),
      createdAt: readString(order, 'createdAt'),
      lines,
    }
  })
}

export async function receivePurchaseOrder(
  token: string,
  input: {
    purchaseOrderId: string
    siteId: string
    reference?: string
    lines: Array<{ purchaseOrderLineId: string; quantity: number }>
  },
) {
  return request(
    '/api/receiving',
    { method: 'POST', body: JSON.stringify(input) },
    token,
  )
}

export async function getTransfers(token: string): Promise<StockTransfer[]> {
  const body = await request('/api/transfers', {}, token)
  return readArray(body, 'transfers').map((transfer) => ({
    id: readString(transfer, 'id'),
    reference: readString(transfer, 'reference'),
    status: readString(transfer, 'status'),
    createdAt: readString(transfer, 'createdAt'),
    sourceSite: readSiteSummary(transfer.sourceSite),
    destinationSite: readSiteSummary(transfer.destinationSite),
    lines: readArray(transfer, 'lines').map((line) => {
      if (!isRecord(line.item)) throw new Error('The API returned an incomplete transfer.')
      return {
        id: readString(line, 'id'),
        itemId: readString(line, 'itemId'),
        quantity: String(line.quantity),
        receivedQty: String(line.receivedQty),
        inTransitQty: String(line.inTransitQty),
        item: readItem(line.item),
      }
    }),
  }))
}

export async function createTransfer(
  token: string,
  input: {
    reference: string
    sourceSiteId: string
    destinationSiteId: string
    lines: Array<{ itemId: string; quantity: number }>
  },
) {
  return request('/api/transfers', {
    method: 'POST',
    body: JSON.stringify(input),
  }, token)
}

export async function dispatchTransfer(token: string, transferId: string) {
  return request(
    `/api/transfers/${encodeURIComponent(transferId)}/dispatch`,
    { method: 'POST' },
    token,
  )
}

export async function receiveTransfer(
  token: string,
  transferId: string,
  lines: Array<{ transferLineId: string; quantity: number }>,
) {
  return request(
    `/api/transfers/${encodeURIComponent(transferId)}/receive`,
    { method: 'POST', body: JSON.stringify({ lines }) },
    token,
  )
}

export async function getStockCounts(token: string): Promise<StockCountRecord[]> {
  const body = await request('/api/stock-counts', {}, token)
  return readArray(body, 'stockCounts').map((count) => ({
    id: readString(count, 'id'),
    reference: readString(count, 'reference'),
    status: readString(count, 'status'),
    createdAt: readString(count, 'createdAt'),
    site: readSiteSummary(count.site),
    lines: readArray(count, 'lines').map((line) => {
      if (!isRecord(line.item)) throw new Error('The API returned an incomplete stock count.')
      return {
        id: readString(line, 'id'),
        itemId: readString(line, 'itemId'),
        expectedQty: String(line.expectedQty),
        countedQty: String(line.countedQty),
        item: readItem(line.item),
      }
    }),
  }))
}

export async function createStockCount(
  token: string,
  input: {
    reference: string
    siteId: string
    lines: Array<{ itemId: string; countedQty: number }>
  },
) {
  return request('/api/stock-counts', {
    method: 'POST',
    body: JSON.stringify(input),
  }, token)
}

export async function updateStockCountStatus(
  token: string,
  countId: string,
  action: 'submit' | 'approve' | 'reject',
) {
  return request(
    `/api/stock-counts/${encodeURIComponent(countId)}/${action}`,
    { method: 'POST' },
    token,
  )
}
