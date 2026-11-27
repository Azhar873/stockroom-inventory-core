
import "dotenv/config";
import express from "express";
import cors from "cors";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { z } from "zod";

// --------------------------------------------------
// App & Database Setup
// --------------------------------------------------

const app = express();
const PORT = Number(process.env.PORT) || 4000;

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is missing in .env");
}

if (!process.env.JWT_SECRET) {
  throw new Error("JWT_SECRET is missing in .env");
}

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL,
});

const prisma = new PrismaClient({ adapter });

// --------------------------------------------------
// Middleware
// --------------------------------------------------

app.use(
  cors({
    origin: "http://localhost:5173",
  })
);

app.use(express.json());

// --------------------------------------------------
// Health Check
// --------------------------------------------------

app.get("/api/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "StockRoom API is running",
    version: "1.0.0",
  });
});

// --------------------------------------------------
// Database Check
// --------------------------------------------------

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

// --------------------------------------------------
// Company Registration Validation
// --------------------------------------------------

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

// --------------------------------------------------
// Company Registration API
// --------------------------------------------------

app.post("/api/auth/register", async (req, res) => {
  const validation = registerSchema.safeParse(req.body);

  if (!validation.success) {
    return res.status(400).json({
      success: false,
      message: "Invalid registration data",
      errors: validation.error.flatten(),
    });
  }

  const {
    companyName,
    companyCode,
    name,
    email,
    password,
  } = validation.data;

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

      return {
        company,
        user,
        membership,
      };
    });

    const token = jwt.sign(
      {
        userId: result.user.id,
        companyId: result.company.id,
        role: result.membership.role,
      },
      process.env.JWT_SECRET,
      {
        expiresIn: "1d",
      }
    );

    return res.status(201).json({
      success: true,
      message: "Company registered successfully",
      token,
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

// --------------------------------------------------
// 404 Route
// --------------------------------------------------

app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "Route not found",
  });
});

// --------------------------------------------------
// Start Server
// --------------------------------------------------

const server = app.listen(PORT, () => {
  console.log(`StockRoom API running at http://localhost:${PORT}`);
});

// --------------------------------------------------
// Graceful Shutdown
// --------------------------------------------------

async function shutdown() {
  console.log("Shutting down StockRoom API...");

  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
