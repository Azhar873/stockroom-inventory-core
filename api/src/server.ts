import "dotenv/config";
import { createServer } from "node:http";
import express, { type Request, type Response, type NextFunction } from "express";
import cors from "cors";
import { PrismaClient, Prisma } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { createInventoryRouter } from "./inventory.js";
import { createLedgerHandler } from "./ledger.js";
import { createStockSocketServer, emitStockUpdated } from "./stockSocket.js";
import { createItemImportQueue } from "./itemImportQueue.js";
import { createItemImportConsumer } from "./itemImportConsumer.js";

const app = express();
const PORT = Number(process.env.PORT) || 4000;
const SESSION_DURATION_MS = 24 * 60 * 60 * 1000;

const databaseUrl = process.env.DATABASE_URL;
const configuredJwtSecret = process.env.JWT_SECRET;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is missing");
}

if (!configuredJwtSecret) {
  throw new Error("JWT_SECRET is missing");
}

const jwtSecret: string = configuredJwtSecret;

const adapter = new PrismaPg({ connectionString: databaseUrl });
const prisma = new PrismaClient({ adapter });
const itemImportQueue = process.env.REDIS_URL
  ? createItemImportQueue(process.env.REDIS_URL)
  : null;
const itemImportConsumer = process.env.REDIS_URL
  ? createItemImportConsumer(prisma, process.env.REDIS_URL)
  : null;

const allowedOrigins = new Set(["http://localhost:5173"]);
if (process.env.WEB_ORIGIN) {
  const webOrigin = process.env.WEB_ORIGIN.includes("://")
    ? process.env.WEB_ORIGIN
    : `https://${process.env.WEB_ORIGIN}`;
  allowedOrigins.add(new URL(webOrigin).origin);
}
const httpServer = createServer(app);
const io = createStockSocketServer(httpServer, prisma, jwtSecret, allowedOrigins);
app.use(cors({
  origin: (origin, callback) => {
    callback(null, !origin || allowedOrigins.has(origin));
  },
}));
app.use(express.json({ limit: "2mb" }));

type AuthContext = {
  userId: string;
  companyId: string;
  membershipId: string;
  sessionId: string;
  role: string;
};

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

const registerSchema = z.object({
  companyName: z.string().trim().min(2).max(100),
  companyCode: z
    .string()
    .trim()
    .min(2)
    .max(30)
    .regex(/^[a-zA-Z0-9_-]+$/),
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email(),
  password: z.string().min(8).max(72),
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1).max(72),
  companyCode: z
    .string()
    .trim()
    .min(2)
    .max(30)
    .regex(/^[a-zA-Z0-9_-]+$/)
    .optional(),
});

const roleSchema = z.enum(["OWNER", "ADMIN", "MANAGER", "STAFF", "VIEWER"]);

const userCreateSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email(),
  password: z.string().min(8).max(72).optional(),
  role: roleSchema.default("STAFF"),
  siteIds: z.array(z.string().uuid()).default([]),
});

const userUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    email: z.string().trim().email().optional(),
    role: roleSchema.optional(),
    isActive: z.boolean().optional(),
    siteIds: z.array(z.string().uuid()).optional(),
  })
  .refine((value) => Object.keys(value).length > 0);

const companyUpdateSchema = z.object({
  name: z.string().trim().min(2).max(100),
});

const siteCreateSchema = z.object({
  name: z.string().trim().min(2).max(100),
  code: z.string().trim().min(2).max(30).regex(/^[a-zA-Z0-9_-]+$/),
  address: z.string().trim().max(250).optional(),
});

const siteUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    code: z.string().trim().min(2).max(30).regex(/^[a-zA-Z0-9_-]+$/).optional(),
    address: z.string().trim().max(250).nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0);

const movementCreateSchema = z.object({
  siteId: z.string().uuid(),
  itemId: z.string().uuid(),
  movementType: z.enum([
    "RECEIPT",
    "ISSUE",
    "TRANSFER_IN",
    "TRANSFER_OUT",
    "COUNT_ADJUSTMENT",
  ]),
  direction: z.enum(["IN", "OUT"]),
  quantity: z.coerce.number().finite().positive().max(999999999),
  referenceType: z.string().trim().max(60).optional(),
  referenceId: z.string().trim().max(100).optional(),
  idempotencyKey: z.string().trim().min(8).max(100).optional(),
  notes: z.string().trim().max(500).optional(),
});

function createToken(session: {
  id: string;
  membership: {
    userId: string;
    companyId: string;
    role: string;
  };
}) {
  return jwt.sign(
    {
      userId: session.membership.userId,
      companyId: session.membership.companyId,
      role: session.membership.role,
    },
    jwtSecret,
    { jwtid: session.id, expiresIn: "1d" }
  );
}

async function authenticate(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const authorization = req.header("authorization");
  const token = authorization?.startsWith("Bearer ")
    ? authorization.slice("Bearer ".length)
    : undefined;

  if (!token) {
    return res.status(401).json({
      success: false,
      message: "Authentication required",
    });
  }

  try {
    const payload = jwt.verify(token, jwtSecret);

    if (
      typeof payload === "string" ||
      typeof payload.jti !== "string" ||
      typeof payload.userId !== "string" ||
      typeof payload.companyId !== "string"
    ) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired session",
      });
    }

    const session = await prisma.authSession.findUnique({
      where: { id: payload.jti },
      include: { membership: true },
    });

    if (
      !session ||
      session.revokedAt ||
      session.expiresAt <= new Date() ||
      !session.membership.isActive ||
      session.membership.userId !== payload.userId ||
      session.membership.companyId !== payload.companyId
    ) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired session",
      });
    }

    req.auth = {
      userId: session.membership.userId,
      companyId: session.membership.companyId,
      membershipId: session.membership.id,
      sessionId: session.id,
      role: session.membership.role,
    };

    return next();
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired session",
      });
    }

    return next(error);
  }
}

function requireRoles(...roles: AuthContext["role"][]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.auth || !roles.includes(req.auth.role)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to perform this action",
      });
    }

    return next();
  };
}

async function recordAudit(
  transaction: Prisma.TransactionClient,
  entry: {
    companyId: string;
    actorUserId?: string;
    action: string;
    entityType: string;
    entityId?: string;
    summary?: string;
  },
) {
  await transaction.auditLog.create({
    data: {
      companyId: entry.companyId,
      actorUserId: entry.actorUserId ?? null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      summary: entry.summary ?? null,
    },
  });
}

function isUniqueConstraintError(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002"
  );
}

const rolePermissions: Record<string, string[]> = {
  OWNER: ["users:read", "users:write", "organisation:read", "organisation:write", "sites:read", "sites:write", "ledger:read", "ledger:write", "audit:read", "items:read", "items:write", "catalog:write", "imports:read", "imports:write", "receiving:read", "receiving:write", "transfers:read", "transfers:write", "transfers:dispatch", "transfers:receive", "counts:read", "counts:write", "counts:approve"],
  ADMIN: ["users:read", "users:write", "organisation:read", "organisation:write", "sites:read", "sites:write", "ledger:read", "ledger:write", "audit:read", "items:read", "items:write", "catalog:write", "imports:read", "imports:write", "receiving:read", "receiving:write", "transfers:read", "transfers:write", "transfers:dispatch", "transfers:receive", "counts:read", "counts:write", "counts:approve"],
  MANAGER: ["sites:read", "sites:write", "ledger:read", "ledger:write", "items:read", "items:write", "catalog:write", "imports:read", "imports:write", "receiving:read", "receiving:write", "transfers:read", "transfers:write", "transfers:dispatch", "transfers:receive", "counts:read", "counts:write", "counts:approve"],
  STAFF: ["sites:read", "ledger:read", "ledger:write", "items:read", "receiving:read", "receiving:write", "transfers:read", "transfers:write", "transfers:dispatch", "transfers:receive", "counts:read", "counts:write"],
  VIEWER: ["sites:read", "ledger:read", "items:read", "receiving:read", "transfers:read", "counts:read"],
};

function requirePermission(permission: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const grants = req.auth ? rolePermissions[req.auth.role] : undefined;
    if (!grants?.includes(permission)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to perform this action",
      });
    }

    return next();
  };
}

function hasFullSiteAccess(auth: AuthContext) {
  return ["OWNER", "ADMIN", "MANAGER"].includes(auth.role);
}

app.get("/api/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "StockRoom API is running",
    version: "1.0.0",
  });
});

app.get("/api/db-check", async (req, res) => {
  try {
    const companyCount = await prisma.company.count();

    res.status(200).json({
      success: true,
      message: "PostgreSQL connected successfully",
      database: "connected",
      companyCount,
    });
  } catch (error) {
    console.error("Database connection error:", error);

    res.status(500).json({
      success: false,
      message: "Database connection failed",
    });
  }
});

app.post("/api/auth/register", async (req, res) => {
  const validation = registerSchema.safeParse(req.body);

  if (!validation.success) {
    return res.status(400).json({
      success: false,
      message: "Invalid registration data",
      errors: validation.error.flatten(),
    });
  }

  const { companyName, companyCode, name, email, password } = validation.data;
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);

  try {
    const hashedPassword = await bcrypt.hash(password, 12);
    const result = await prisma.$transaction(async (tx) => {
      const company = await tx.company.create({
        data: {
          name: companyName,
          code: companyCode.toUpperCase(),
        },
      });

      const user = await tx.user.create({
        data: {
          name,
          email: email.toLowerCase(),
          password: hashedPassword,
        },
      });

      const membership = await tx.membership.create({
        data: {
          companyId: company.id,
          userId: user.id,
          role: "OWNER",
        },
      });

      const session = await tx.authSession.create({
        data: {
          membershipId: membership.id,
          expiresAt,
        },
        include: { membership: true },
      });

      await recordAudit(tx, {
        companyId: company.id,
        actorUserId: user.id,
        action: "ORGANISATION_CREATED",
        entityType: "Company",
        entityId: company.id,
        summary: `Created organisation ${company.name}`,
      });

      return { company, user, membership, session };
    });

    return res.status(201).json({
      success: true,
      message: "Company registered successfully",
      token: createToken(result.session),
      company: {
        id: result.company.id,
        name: result.company.name,
        code: result.company.code,
      },
      user: {
        id: result.user.id,
        name: result.user.name,
        email: result.user.email,
        role: result.membership.role,
      },
    });
  } catch (error: unknown) {
    console.error("Registration error:", error);

    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return res.status(409).json({
        success: false,
        message: "Company code or email already exists",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Registration failed",
    });
  }
});

app.post("/api/auth/login", async (req, res) => {
  const validation = loginSchema.safeParse(req.body);

  if (!validation.success) {
    return res.status(400).json({
      success: false,
      message: "Invalid login data",
      errors: validation.error.flatten(),
    });
  }

  const { email, password, companyCode } = validation.data;

  try {
    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
      include: {
        memberships: {
          include: { company: true },
        },
      },
    });

    if (!user || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    const memberships = companyCode
      ? user.memberships.filter(
          (membership) =>
            membership.isActive &&
            membership.company.code === companyCode.toUpperCase()
        )
      : user.memberships.filter((membership) => membership.isActive);

    if (memberships.length === 0) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    if (memberships.length > 1) {
      return res.status(409).json({
        success: false,
        message: "Company code is required to select an organisation",
      });
    }

    const membership = memberships[0];
    if (!membership) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    const session = await prisma.$transaction(async (tx) => {
      const createdSession = await tx.authSession.create({
        data: {
          membershipId: membership.id,
          expiresAt: new Date(Date.now() + SESSION_DURATION_MS),
        },
        include: { membership: true },
      });

      await recordAudit(tx, {
        companyId: membership.companyId,
        actorUserId: user.id,
        action: "USER_SIGNED_IN",
        entityType: "User",
        entityId: user.id,
        summary: "User signed in",
      });

      return createdSession;
    });

    return res.status(200).json({
      success: true,
      message: "Login successful",
      token: createToken(session),
      company: {
        id: membership.company.id,
        name: membership.company.name,
        code: membership.company.code,
      },
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: membership.role,
      },
    });
  } catch (error) {
    console.error("Login error:", error);
    return res.status(500).json({
      success: false,
      message: "Login failed",
    });
  }
});

app.get("/api/auth/me", authenticate, async (req, res) => {
  try {
    const [user, company] = await Promise.all([
      prisma.user.findUnique({
        where: { id: req.auth!.userId },
        select: { id: true, name: true, email: true },
      }),
      prisma.company.findUnique({
        where: { id: req.auth!.companyId },
        select: { id: true, name: true, code: true },
      }),
    ]);

    if (!user || !company) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired session",
      });
    }

    return res.status(200).json({
      success: true,
      user: { ...user, role: req.auth!.role },
      company,
    });
  } catch (error) {
    console.error("Profile lookup error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to load profile",
    });
  }
});

app.post("/api/auth/logout", authenticate, async (req, res) => {
  try {
    await prisma.$transaction(async (tx) => {
      await tx.authSession.update({
        where: { id: req.auth!.sessionId },
        data: { revokedAt: new Date() },
      });
      await recordAudit(tx, {
        companyId: req.auth!.companyId,
        actorUserId: req.auth!.userId,
        action: "USER_SIGNED_OUT",
        entityType: "User",
        entityId: req.auth!.userId,
        summary: "User signed out",
      });
    });

    return res.status(200).json({
      success: true,
      message: "Logout successful",
    });
  } catch (error) {
    console.error("Logout error:", error);
    return res.status(500).json({
      success: false,
      message: "Logout failed",
    });
  }
});

app.get(
  "/api/permissions/admin",
  authenticate,
  requireRoles("OWNER", "ADMIN"),
  (req, res) => {
    res.status(200).json({
      success: true,
      message: "Admin access granted",
    });
  }
);

app.get(
  "/api/organizations/current",
  authenticate,
  requirePermission("organisation:read"),
  async (req, res) => {
  const company = await prisma.company.findUnique({
    where: { id: req.auth!.companyId },
    select: { id: true, name: true, code: true, createdAt: true },
    },
  );

  if (!company) {
    return res.status(404).json({
      success: false,
      message: "Organisation not found",
    });
  }

  return res.status(200).json({ success: true, company });
});

app.patch(
  "/api/organizations/current",
  authenticate,
  requirePermission("organisation:write"),
  async (req, res) => {
    const validation = companyUpdateSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid organisation details",
        errors: validation.error.flatten(),
      });
    }

    try {
      const company = await prisma.$transaction(async (tx) => {
        const updated = await tx.company.update({
          where: { id: req.auth!.companyId },
          data: { name: validation.data.name },
          select: { id: true, name: true, code: true, createdAt: true },
        });
        await recordAudit(tx, {
          companyId: updated.id,
          actorUserId: req.auth!.userId,
          action: "ORGANISATION_UPDATED",
          entityType: "Company",
          entityId: updated.id,
          summary: `Updated organisation name to ${updated.name}`,
        });
        return updated;
      });

      return res.status(200).json({ success: true, company });
    } catch (error) {
      console.error("Organisation update error:", error);
      return res.status(500).json({
        success: false,
        message: "Unable to update organisation",
      });
    }
  },
);

app.get("/api/users", authenticate, requirePermission("users:read"), async (req, res) => {
  const memberships = await prisma.membership.findMany({
    where: { companyId: req.auth!.companyId },
    orderBy: { createdAt: "asc" },
    include: {
      user: { select: { id: true, name: true, email: true, createdAt: true } },
      siteAccess: { select: { siteId: true } },
    },
  });

  return res.status(200).json({
    success: true,
    users: memberships.map((membership) => ({
      ...membership.user,
      membershipId: membership.id,
      role: membership.role,
      isActive: membership.isActive,
      createdAt: membership.createdAt,
      siteIds: membership.siteAccess.map((access) => access.siteId),
    })),
  });
});

app.post(
  "/api/users",
  authenticate,
  requirePermission("users:write"),
  async (req, res) => {
    const validation = userCreateSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid user details",
        errors: validation.error.flatten(),
      });
    }

    const { name, email, password, role, siteIds } = validation.data;
    if (
      (role === "OWNER" || role === "ADMIN") &&
      req.auth!.role !== "OWNER"
    ) {
      return res.status(403).json({
        success: false,
        message: "Only an owner can grant owner or admin access",
      });
    }

    try {
      const result = await prisma.$transaction(async (tx) => {
        let user = await tx.user.findUnique({
          where: { email: email.toLowerCase() },
        });

        if (!user) {
          if (!password) {
            throw new Error("A password is required for a new user");
          }
          user = await tx.user.create({
            data: {
              name,
              email: email.toLowerCase(),
              password: await bcrypt.hash(password, 12),
            },
          });
        }

        const existingMembership = await tx.membership.findUnique({
          where: {
            companyId_userId: {
              companyId: req.auth!.companyId,
              userId: user.id,
            },
          },
        });
        if (existingMembership) {
          throw new Error("This user already belongs to the organisation");
        }

        const membership = await tx.membership.create({
          data: {
            companyId: req.auth!.companyId,
            userId: user.id,
            role,
          },
        });
        if (siteIds.length > 0) {
          const validSiteCount = await tx.site.count({
            where: {
              id: { in: siteIds },
              companyId: req.auth!.companyId,
              isActive: true,
            },
          });
          if (validSiteCount !== siteIds.length) {
            throw new Error("Choose active sites from this organisation");
          }
          await tx.membershipSiteAccess.createMany({
            data: siteIds.map((siteId) => ({
              membershipId: membership.id,
              siteId,
            })),
          });
        }

        await recordAudit(tx, {
          companyId: req.auth!.companyId,
          actorUserId: req.auth!.userId,
          action: "USER_CREATED",
          entityType: "Membership",
          entityId: membership.id,
          summary: `Added ${user.email} with ${role} access`,
        });

        return { membership, user };
      });

      return res.status(201).json({
        success: true,
        user: {
          membershipId: result.membership.id,
          role: result.membership.role,
          isActive: result.membership.isActive,
          createdAt: result.membership.createdAt,
          siteIds,
          id: result.user.id,
          name: result.user.name,
          email: result.user.email,
        },
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        return res.status(409).json({
          success: false,
          message: "A user with this email already exists",
        });
      }
      if (error instanceof Error && error.message === "A password is required for a new user") {
        return res.status(400).json({
          success: false,
          message: error.message,
        });
      }
      if (error instanceof Error && error.message === "This user already belongs to the organisation") {
        return res.status(409).json({
          success: false,
          message: error.message,
        });
      }
      if (error instanceof Error && error.message === "Choose active sites from this organisation") {
        return res.status(400).json({
          success: false,
          message: error.message,
        });
      }
      console.error("User creation error:", error);
      return res.status(500).json({
        success: false,
        message: "Unable to create user",
      });
    }
  },
);

app.patch(
  "/api/users/:membershipId",
  authenticate,
  requirePermission("users:write"),
  async (req, res) => {
    const validation = userUpdateSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid user details",
        errors: validation.error.flatten(),
      });
    }

    const input = validation.data;
    const membershipId = Array.isArray(req.params.membershipId)
      ? req.params.membershipId[0]
      : req.params.membershipId;

    if (!membershipId) {
      return res.status(400).json({
        success: false,
        message: "Invalid membership ID",
      });
    }

    try {
      const existing = await prisma.membership.findFirst({
        where: {
          id: membershipId,
          companyId: req.auth!.companyId,
        },
        include: {
          user: true,
          siteAccess: { select: { siteId: true } },
        },
      });
      if (!existing) {
        return res.status(404).json({
          success: false,
          message: "User not found in this organisation",
        });
      }

      const currentSiteIds = existing.siteAccess
        .map((access) => access.siteId)
        .sort();
      const requestedSiteIds = input.siteIds?.slice().sort();
      const siteIdsChanged =
        requestedSiteIds !== undefined &&
        (currentSiteIds.length !== requestedSiteIds.length ||
          currentSiteIds.some((siteId, index) => siteId !== requestedSiteIds[index]));
      const changes = [
        ...(input.name !== undefined && input.name !== existing.user.name
          ? ["name"]
          : []),
        ...(input.email !== undefined &&
        input.email.toLowerCase() !== existing.user.email
          ? ["email"]
          : []),
        ...(input.role !== undefined && input.role !== existing.role
          ? [`role ${existing.role} to ${input.role}`]
          : []),
        ...(input.isActive !== undefined && input.isActive !== existing.isActive
          ? [input.isActive ? "access activated" : "access deactivated"]
          : []),
        ...(siteIdsChanged ? ["site assignments"] : []),
      ];
      const changeSummary = changes.join(", ");

      if (
        input.role &&
        (input.role === "OWNER" || input.role === "ADMIN") &&
        input.role !== existing.role &&
        req.auth!.role !== "OWNER"
      ) {
        return res.status(403).json({
          success: false,
          message: "Only an owner can grant owner or admin access",
        });
      }

      const removingOwnerAccess =
        existing.role === "OWNER" &&
        ((input.role !== undefined && input.role !== "OWNER") ||
          input.isActive === false);
      if (removingOwnerAccess) {
        if (req.auth!.role !== "OWNER") {
          return res.status(403).json({
            success: false,
            message: "Only an owner can change another owner's access",
          });
        }
        if (existing.userId === req.auth!.userId) {
          return res.status(409).json({
            success: false,
            message: "You cannot remove your own owner access",
          });
        }
      }

      const result = await prisma.$transaction(async (tx) => {
        if (removingOwnerAccess) {
          const activeOwners = await tx.membership.count({
            where: {
              companyId: req.auth!.companyId,
              role: "OWNER",
              isActive: true,
            },
          });
          if (activeOwners <= 1) {
            throw new Error("The organisation must keep at least one active owner");
          }
        }

        if (input.siteIds !== undefined) {
          const validSiteCount = await tx.site.count({
            where: {
              id: { in: input.siteIds },
              companyId: req.auth!.companyId,
              isActive: true,
            },
          });
          if (validSiteCount !== input.siteIds.length) {
            throw new Error("Choose active sites from this organisation");
          }
          await tx.membershipSiteAccess.deleteMany({
            where: { membershipId: existing.id },
          });
          if (input.siteIds.length > 0) {
            await tx.membershipSiteAccess.createMany({
              data: input.siteIds.map((siteId) => ({
                membershipId: existing.id,
                siteId,
              })),
            });
          }
        }

        const updatedMembership = await tx.membership.update({
          where: { id: existing.id },
          data: {
            ...(input.role !== undefined ? { role: input.role } : {}),
            ...(input.isActive !== undefined
              ? { isActive: input.isActive }
              : {}),
          },
        });
        if (input.isActive === false) {
          await tx.authSession.updateMany({
            where: { membershipId: existing.id, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        }
        const siteAccess = await tx.membershipSiteAccess.findMany({
          where: { membershipId: updatedMembership.id },
          select: { siteId: true },
        });
        const updatedUser = await tx.user.update({
          where: { id: existing.userId },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.email !== undefined
              ? { email: input.email.toLowerCase() }
              : {}),
          },
          select: { id: true, name: true, email: true, createdAt: true },
        });
        if (changeSummary) {
          await recordAudit(tx, {
            companyId: req.auth!.companyId,
            actorUserId: req.auth!.userId,
            action: "USER_UPDATED",
            entityType: "Membership",
            entityId: updatedMembership.id,
            summary: `Updated ${updatedUser.email}: ${changeSummary}`,
          });
        }
        return { updatedMembership, updatedUser, siteAccess };
      }, { isolationLevel: "Serializable" });

      return res.status(200).json({
        success: true,
        user: {
          ...result.updatedUser,
          membershipId: result.updatedMembership.id,
          role: result.updatedMembership.role,
          isActive: result.updatedMembership.isActive,
          createdAt: result.updatedMembership.createdAt,
          siteIds: result.siteAccess.map((access) => access.siteId),
        },
      });
    } catch (error) {
      if (error instanceof Error && error.message === "Choose active sites from this organisation") {
        return res.status(400).json({
          success: false,
          message: error.message,
        });
      }
      if (
        error instanceof Error &&
        error.message === "The organisation must keep at least one active owner"
      ) {
        return res.status(409).json({
          success: false,
          message: error.message,
        });
      }
      if (isUniqueConstraintError(error)) {
        return res.status(409).json({
          success: false,
          message: "A user with this email already exists",
        });
      }
      console.error("User update error:", error);
      return res.status(500).json({
        success: false,
        message: "Unable to update user",
      });
    }
  },
);

app.get("/api/roles", authenticate, (req, res) => {
  return res.status(200).json({
    success: true,
    currentRole: req.auth!.role,
    roles: Object.entries(rolePermissions).map(([name, grants]) => ({
      name,
      permissions: grants,
    })),
  });
});

app.get("/api/permissions", authenticate, (req, res) => {
  return res.status(200).json({
    success: true,
    role: req.auth!.role,
    permissions: rolePermissions[req.auth!.role] ?? [],
  });
});

app.get("/api/sites", authenticate, requirePermission("sites:read"), async (req, res) => {
  const sites = await prisma.site.findMany({
    where: {
      companyId: req.auth!.companyId,
      ...(!hasFullSiteAccess(req.auth!)
        ? {
            isActive: true,
            memberAccess: { some: { membershipId: req.auth!.membershipId } },
          }
        : {}),
    },
    orderBy: { name: "asc" },
  });
  return res.status(200).json({ success: true, sites });
});

app.post(
  "/api/sites",
  authenticate,
  requirePermission("sites:write"),
  async (req, res) => {
    const validation = siteCreateSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid site details",
        errors: validation.error.flatten(),
      });
    }

    try {
      const site = await prisma.$transaction(async (tx) => {
        const created = await tx.site.create({
          data: {
            ...validation.data,
            address: validation.data.address ?? null,
            code: validation.data.code.toUpperCase(),
            companyId: req.auth!.companyId,
          },
        });
        await recordAudit(tx, {
          companyId: req.auth!.companyId,
          actorUserId: req.auth!.userId,
          action: "SITE_CREATED",
          entityType: "Site",
          entityId: created.id,
          summary: `Created site ${created.name} (${created.code})`,
        });
        return created;
      });

      return res.status(201).json({ success: true, site });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        return res.status(409).json({
          success: false,
          message: "A site with this code already exists",
        });
      }
      console.error("Site creation error:", error);
      return res.status(500).json({
        success: false,
        message: "Unable to create site",
      });
    }
  },
);

app.patch(
  "/api/sites/:siteId",
  authenticate,
  requirePermission("sites:write"),
  async (req, res) => {
    const validation = siteUpdateSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid site details",
        errors: validation.error.flatten(),
      });
    }

    const siteId = Array.isArray(req.params.siteId)
      ? req.params.siteId[0]
      : req.params.siteId;

    if (!siteId) {
      return res.status(400).json({
        success: false,
        message: "Invalid site ID",
      });
    }

    const existing = await prisma.site.findFirst({
      where: { id: siteId, companyId: req.auth!.companyId },
    });
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: "Site not found in this organisation",
      });
    }

    try {
      const site = await prisma.$transaction(async (tx) => {
        const updated = await tx.site.update({
          where: { id: existing.id },
          data: {
            ...(validation.data.name !== undefined
              ? { name: validation.data.name }
              : {}),
            ...(validation.data.code !== undefined
              ? { code: validation.data.code.toUpperCase() }
              : {}),
            ...(validation.data.address !== undefined
              ? { address: validation.data.address }
              : {}),
            ...(validation.data.isActive !== undefined
              ? { isActive: validation.data.isActive }
              : {}),
          },
        });
        if (validation.data.isActive === false) {
          await tx.membershipSiteAccess.deleteMany({
            where: { siteId: updated.id },
          });
        }
        await recordAudit(tx, {
          companyId: req.auth!.companyId,
          actorUserId: req.auth!.userId,
          action: "SITE_UPDATED",
          entityType: "Site",
          entityId: updated.id,
          summary: `Updated site ${updated.name}`,
        });
        return updated;
      });
      return res.status(200).json({ success: true, site });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        return res.status(409).json({
          success: false,
          message: "A site with this code already exists",
        });
      }
      console.error("Site update error:", error);
      return res.status(500).json({
        success: false,
        message: "Unable to update site",
      });
    }
  },
);

app.get(
  "/api/ledger",
  authenticate,
  requirePermission("ledger:read"),
  createLedgerHandler(prisma),
);

app.get(
  "/api/stock-levels",
  authenticate,
  requirePermission("ledger:read"),
  async (req, res) => {
    const siteId = typeof req.query.siteId === "string" ? req.query.siteId : undefined;
    const where: Prisma.StockMovementWhereInput = {
      companyId: req.auth!.companyId,
      ...(siteId ? { siteId } : {}),
      ...(!hasFullSiteAccess(req.auth!)
        ? {
            site: {
              is: {
                memberAccess: {
                  some: { membershipId: req.auth!.membershipId },
                },
              },
            },
          }
        : {}),
    };
    const aggregates = await prisma.stockMovement.groupBy({
      by: ["siteId", "itemId", "direction"],
      where,
      _sum: { quantity: true },
    });
    const balances = new Map<string, Prisma.Decimal>();
    for (const aggregate of aggregates) {
      const key = `${aggregate.siteId}:${aggregate.itemId}`;
      const quantity = aggregate._sum.quantity ?? new Prisma.Decimal(0);
      const signedQuantity = aggregate.direction === "IN" ? quantity : quantity.negated();
      balances.set(key, (balances.get(key) ?? new Prisma.Decimal(0)).plus(signedQuantity));
    }

    const [items, sites] = await Promise.all([
      prisma.item.findMany({
        where: {
          companyId: req.auth!.companyId,
          id: { in: [...new Set(aggregates.map((row) => row.itemId))] },
        },
        select: { id: true, name: true, sku: true, unit: true },
      }),
      prisma.site.findMany({
        where: {
          companyId: req.auth!.companyId,
          id: { in: [...new Set(aggregates.map((row) => row.siteId))] },
        },
        select: { id: true, name: true, code: true },
      }),
    ]);
    const itemsById = new Map(items.map((item) => [item.id, item]));
    const sitesById = new Map(sites.map((site) => [site.id, site]));
    const stockLevels = [...balances.entries()].flatMap(([key, quantity]) => {
      const separator = key.indexOf(":");
      const siteId = key.slice(0, separator);
      const itemId = key.slice(separator + 1);
      const item = itemsById.get(itemId);
      const site = sitesById.get(siteId);
      if (!item || !site) return [];
      return [{ site, item, quantity: quantity.toString() }];
    });

    return res.status(200).json({ success: true, stockLevels });
  },
);

app.post(
  "/api/ledger",
  authenticate,
  requirePermission("ledger:write"),
  async (req, res) => {
    const validation = movementCreateSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid stock movement",
        errors: validation.error.flatten(),
      });
    }

    const input = validation.data;
    const expectedDirection =
      input.movementType === "RECEIPT" || input.movementType === "TRANSFER_IN"
        ? "IN"
        : input.movementType === "ISSUE" || input.movementType === "TRANSFER_OUT"
          ? "OUT"
          : input.direction;

    if (input.direction !== expectedDirection) {
      return res.status(400).json({
        success: false,
        message: "Movement type and stock direction do not match",
      });
    }

    try {
      const movement = await prisma.$transaction(async (tx) => {
        if (
          !hasFullSiteAccess(req.auth!) &&
          !(await tx.membershipSiteAccess.findUnique({
            where: {
              membershipId_siteId: {
                membershipId: req.auth!.membershipId,
                siteId: input.siteId,
              },
            },
          }))
        ) {
          throw new Error("You do not have access to the selected site");
        }

        const [site, item] = await Promise.all([
          tx.site.findFirst({
            where: {
              id: input.siteId,
              companyId: req.auth!.companyId,
              isActive: true,
            },
          }),
          tx.item.findFirst({
            where: {
              id: input.itemId,
              companyId: req.auth!.companyId,
              isActive: true,
            },
          }),
        ]);
        if (!site || !item) {
          throw new Error("The selected site or item is unavailable");
        }

        if (input.direction === "OUT") {
          const [incoming, outgoing] = await Promise.all([
            tx.stockMovement.aggregate({
              where: {
                companyId: req.auth!.companyId,
                siteId: site.id,
                itemId: item.id,
                direction: "IN",
              },
              _sum: { quantity: true },
            }),
            tx.stockMovement.aggregate({
              where: {
                companyId: req.auth!.companyId,
                siteId: site.id,
                itemId: item.id,
                direction: "OUT",
              },
              _sum: { quantity: true },
            }),
          ]);
          const balance = (incoming._sum.quantity ?? new Prisma.Decimal(0)).minus(
            outgoing._sum.quantity ?? new Prisma.Decimal(0),
          );
          if (balance.lessThan(input.quantity)) {
            throw new Error(
              `Insufficient stock; available quantity is ${balance.toString()}`,
            );
          }
        }

        const created = await tx.stockMovement.create({
          data: {
            companyId: req.auth!.companyId,
            siteId: site.id,
            itemId: item.id,
            performedById: req.auth!.userId,
            movementType: input.movementType,
            direction: input.direction,
            quantity: input.quantity,
            referenceType: input.referenceType ?? null,
            referenceId: input.referenceId ?? null,
            idempotencyKey: input.idempotencyKey ?? null,
            notes: input.notes ?? null,
          },
           include: {
            site: { select: { id: true, name: true, code: true } },
            item: { select: { id: true, sku: true, name: true, unit: true } },
          },
        });

        await recordAudit(tx, {
          companyId: req.auth!.companyId,
          actorUserId: req.auth!.userId,
          action: "STOCK_MOVEMENT_RECORDED",
          entityType: "StockMovement",
          entityId: created.id,
          summary: `${created.movementType} ${created.quantity.toString()} ${item.unit} of ${item.sku} at ${site.code}`,
        });
        return created;
      }, { isolationLevel: "Serializable" });

      emitStockUpdated(io, req.auth!.companyId);
      return res.status(201).json({ success: true, movement });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        return res.status(409).json({
          success: false,
          message: "This stock movement has already been recorded",
        });
      }
      if (error instanceof Error && error.message === "The selected site or item is unavailable") {
        return res.status(400).json({
          success: false,
          message: error.message,
        });
      }
      if (error instanceof Error && error.message === "You do not have access to the selected site") {
        return res.status(403).json({
          success: false,
          message: error.message,
        });
      }
      if (error instanceof Error && error.message.startsWith("Insufficient stock")) {
        return res.status(409).json({
          success: false,
          message: error.message,
        });
      }
      console.error("Stock movement error:", error);
      return res.status(500).json({
        success: false,
        message: "Unable to record stock movement",
      });
    }
  },
);

app.get(
  "/api/audit-logs",
  authenticate,
  requirePermission("audit:read"),
  async (req, res) => {
    const requestedLimit = Number(req.query.limit);
    const limit = Number.isFinite(requestedLimit)
      ? Math.min(Math.max(Math.floor(requestedLimit), 1), 100)
      : 50;
    const logs = await prisma.auditLog.findMany({
      where: { companyId: req.auth!.companyId },
      orderBy: { createdAt: "desc" },
      take: limit,
      include: {
        actor: { select: { id: true, name: true, email: true } },
      },
    });
    return res.status(200).json({ success: true, logs });
  },
);

app.use(
  "/api",
  authenticate,
  createInventoryRouter({
    prisma,
    requirePermission,
    ...(itemImportQueue ? { itemImportQueue: itemImportQueue.queue } : {}),
  }),
);

app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "Route not found",
  });
});

const server = httpServer.listen(PORT, () => {
  console.log(`StockRoom API running at http://localhost:${PORT}`);
});

async function shutdown() {
  console.log("Shutting down StockRoom API...");

  server.close(async () => {
    if (itemImportConsumer) await itemImportConsumer.close();
    if (itemImportQueue) await itemImportQueue.close();
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
