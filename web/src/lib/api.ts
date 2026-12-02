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

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

const API_BASE_URL = (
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
  return {
    id: readString(value, 'id'),
    sku: readString(value, 'sku'),
    name: readString(value, 'name'),
    unit: readString(value, 'unit'),
  }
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

export async function getItems(token: string): Promise<InventoryItem[]> {
  const body = await request('/api/items', {}, token)
  return readArray(body, 'items').map(readItem)
}

export async function getLedger(token: string): Promise<StockMovement[]> {
  const body = await request('/api/ledger?limit=100', {}, token)
  return readArray(body, 'movements').map((value) => {
    if (!isRecord(value.site) || !isRecord(value.item)) {
      throw new Error('The API returned an incomplete stock movement.')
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
