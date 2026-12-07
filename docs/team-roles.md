# Stock Inventory Core – Team Roles & Responsibilities

## 1. Project Overview

**Project Name:** `stock-inventory-core`

**Team Size:** 4 Members

**Development Structure:**
- 2 Backend Developers  (Ali Azhar and Niku)
- 2 Frontend Developers (Madhava reddy and vaibhav)

**Approach:** Parallel development with shared API contracts and database architecture.

---

## 2. Team Structure

| Member | Role | Module Ownership |
|---|---|---|
| Member 1 #ALI| Team Lead + Backend Developer | Authentication, Organisation, Ledger |
| Member 2 #Niku| Backend Developer | Inventory, Data Loader, Receiving, Transfers, Counts |
| Member 3 #Madhava| Frontend Developer | Admin, Organisation, Item Master, Data Loader |
| Member 4 #Vaibhav| Frontend Developer | Dashboard, Operations, Counts, Realtime |

---

# 3. Backend Responsibilities

## Member 1 Ali Azhar– Core Backend & System Architecture

**Modules:**
1. Authentication & User Management
2. Organisation Management
3. Roles & Permissions
4. Company & Site Management
5. Stock Ledger
6. Audit Trail

**Features:**
- User registration, login and logout.
- Secure authentication and authorization.
- User creation, updating and deactivation.
- Role-based access control (Admin, Manager, Staff).
- Organisation, company and site management.
- Multi-organisation and site-level data isolation.
- Central stock movement and transaction tracking.
- Audit logs for important user and stock activities.
- Core Prisma schema and database architecture.

**Deliverables:** Authentication APIs, organisation APIs, permission middleware, ledger service, audit service and core database models.

## Member 2 Niku – Inventory & Operations Backend

**Modules:**
1. Item Master
2. Categories & Units
3. Data Loader
4. Receiving
5. Transfers
6. Stock Counts

**Features:**
- Product CRUD and unique SKU validation.
- Category and unit management.
- Unit conversion functionality.
- Product search, filtering and pagination.
- CSV upload and row-level validation (Excel files are not supported yet).
- Import success/failure reports.
- Purchase order management.
- Goods receipt and stock-in processing.
- Warehouse transfers and dispatch.
- In-transit stock tracking.
- Transfer receiving and partial receiving.
- Physical stock counting and reconciliation.
- Stock count submission and approval integration.

**Deliverables:** Item APIs, import APIs, receiving APIs, transfer APIs, stock count APIs and inventory business logic.

---

# 4. Frontend Responsibilities

## Member 3 Madhava reddy– Admin & Inventory Frontend

**Modules:**
1. Authentication UI
2. Admin Dashboard
3. User Management
4. Organisation & Site Management
5. Item Master
6. Categories & Units
7. Data Loader

**Features:**
- Login and authentication screens.
- Dashboard layout and navigation.
- User listing, creation and editing.
- Roles and permissions interface.
- Organisation, company and site management screens.
- Product listing and product forms.
- Category and unit management.
- Product search, filters and pagination.
- CSV upload interface.
- Import progress and row-by-row error reports.
- Backend API integration.

**Deliverables:** Authentication UI, admin dashboard, management screens, Item Master UI and Data Loader UI.

## Member 4  Vaibhav– Operations & Realtime Frontend

**Modules:**
1. Operations Dashboard
2. Purchase Orders
3. Receiving
4. Transfers
5. Stock Counts
6. Approval Workflow
7. Live Updates

**Features:**
- Stock overview and operational dashboard.
- Purchase order creation and listing.
- Goods receipt interface.
- Warehouse transfer creation.
- Transfer dispatch and receiving screens.
- In-transit stock visibility.
- Physical stock counting interface.
- Stock difference display.
- Count submission and approval screens.
- Stock movement history.
- Socket.IO integration.
- Real-time stock updates and notifications.
- Backend API integration.

**Deliverables:** Operations dashboard, receiving UI, transfer UI, stock count UI, approval workflow and realtime notifications.

---

# 5. Module Ownership & Integration

| Module | Backend | Frontend |
|---|---|---|
| Authentication | Member 1 | Member 3 |
| User Management | Member 1 | Member 3 |
| Organisation & Sites | Member 1 | Member 3 |
| Roles & Permissions | Member 1 | Member 3 |
| Ledger & Audit | Member 1 | Member 4 |
| Item Master | Member 2 | Member 3 |
| Categories & Units | Member 2 | Member 3 |
| Data Loader | Member 2 | Member 3 |
| Receiving | Member 2 | Member 4 |
| Transfers | Member 2 | Member 4 |
| Stock Counts | Member 2 | Member 4 |
| Approval Workflow | Member 1 + Member 2 | Member 4 |
| Live Updates | Member 1 + Member 2 | Member 4 |

---

# 6. Development Planning

| Phase | Backend Tasks | Frontend Tasks |
|---|---|---|
| Phase 1 – Foundation | Database schema, authentication, permissions | Project setup, routing, login, dashboard layout |
| Phase 2 – Master Data | Organisation, ledger, Item Master, Data Loader | Admin, organisation, Item Master, Data Loader UI |
| Phase 3 – Operations | Receiving, transfers, stock counts | Receiving, transfers, counting and approval UI |
| Phase 4 – Integration | API integration, validation and testing | API integration, Socket.IO and responsive UI |
| Phase 5 – Finalization | Bug fixes and backend testing | UI testing, bug fixes and final integration |

---

# 7. Technical & Collaboration Guidelines

### Backend
- Maintain one shared Prisma schema.
- Coordinate database migrations.
- Follow consistent REST API conventions.
- Use database transactions for stock operations.
- Enforce organisation and site-level permissions.
- Record all stock movements in the central ledger.

### Frontend
- Build reusable UI components.
- Follow consistent routing and folder structures.
- Implement form validation and error handling.
- Use mock data until APIs are available.
- Integrate APIs according to agreed contracts.

### Git & Team Collaboration
- `main` – Stable code.
- `develop` – Integrated development code.
- Feature branches – Individual development.
- Use pull requests for merging.
- Review code before merging.
- Communicate API and schema changes.

---

# 8. Final Deliverables

| Member | Responsibility |
|---|---|
| Member 1 | Core backend, authentication, organisation, permissions, ledger and audit |
| Member 2 | Inventory backend, Data Loader, receiving, transfers and stock counts |
| Member 3 | Admin frontend, organisation, Item Master and Data Loader |
| Member 4 | Operations frontend, dashboard, stock counts, approval and realtime updates |

## Project Goal

Develop a secure, scalable and modular Stock Inventory Management System with organisation management, inventory tracking, stock operations, data imports, audit history and real-time updates.

## Member 1 Core API

The current core API uses the authenticated membership to determine the company scope; clients do not choose a company ID for management or ledger requests.

| Area | API |
|---|---|
| Authentication | `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout` |
| Organisation | `GET /api/organizations/current`, `PATCH /api/organizations/current` |
| Users and roles | `GET /api/users`, `POST /api/users`, `PATCH /api/users/:membershipId`, `GET /api/roles`, `GET /api/permissions` |
| Sites | `GET /api/sites`, `POST /api/sites`, `PATCH /api/sites/:siteId` |
| Stock ledger | `GET /api/ledger`, `POST /api/ledger` |
| Audit trail | `GET /api/audit-logs` |

Membership deactivation is scoped to an organisation. Owners cannot remove their own owner access, and an organisation must retain an active owner. Staff and Viewer memberships are restricted to their assigned sites; Owners, Admins and Managers have company-wide site access. Stock movement records are append-only and must reference an active site and item in the authenticated company. Item creation remains in Member 2's Item Master module; the core API provides an item lookup for ledger entry.

## Member 2 Inventory & Operations API

These authenticated endpoints use the company from the current membership; clients must not pass a company ID. Site-based operations also enforce the membership's site access. Item CSV imports are limited to 1 MB and 2,000 data rows; BullMQ processes imports asynchronously and persists a row-by-row report. Re-uploading identical CSV content for the same company returns the original report without importing duplicate items. `.xlsx` files are not supported.

| Area | API |
|---|---|
| Items | `GET /api/items` (search and pagination), `POST /api/items`, `PATCH /api/items/:itemId` |
| Categories | `GET /api/categories`, `POST /api/categories`, `PATCH /api/categories/:categoryId` |
| Units | `GET /api/units`, `POST /api/units`, `PATCH /api/units/:unitId`, `POST /api/units/conversions`, `POST /api/units/convert` |
| Imports | `POST /api/imports/items` (queues a job), `GET /api/imports/items/:importId` (job status and row report), `GET /api/imports` |
| Purchase orders | `GET /api/purchase-orders`, `POST /api/purchase-orders`, `POST /api/purchase-orders/:orderId/cancel` |
| Receiving | `GET /api/receiving`, `POST /api/receiving` |
| Transfers | `GET /api/transfers`, `POST /api/transfers`, `POST /api/transfers/:transferId/dispatch`, `POST /api/transfers/:transferId/receive` |
| Stock counts | `GET /api/stock-counts`, `POST /api/stock-counts`, `POST /api/stock-counts/:countId/submit`, `POST /api/stock-counts/:countId/approve`, `POST /api/stock-counts/:countId/reject` |