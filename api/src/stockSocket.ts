import type { Server as HttpServer } from "node:http";
import jwt from "jsonwebtoken";
import type { PrismaClient } from "@prisma/client";
import { Server as SocketIOServer } from "socket.io";

export const STOCK_UPDATED_EVENT = "stock:updated";

function companyRoom(companyId: string) {
  return `company:${companyId}`;
}

export function createStockSocketServer(
  httpServer: HttpServer,
  prisma: PrismaClient,
  jwtSecret: string,
  allowedOrigins: Set<string>,
) {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: (origin, callback) => {
        callback(null, !origin || allowedOrigins.has(origin));
      },
    },
  });

  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.token;
    if (typeof token !== "string" || token.length === 0) {
      next(new Error("Authentication required"));
      return;
    }

    let payload: string | jwt.JwtPayload;
    try {
      payload = jwt.verify(token, jwtSecret);
    } catch {
      next(new Error("Invalid or expired session"));
      return;
    }

    if (
      typeof payload === "string" ||
      typeof payload.jti !== "string" ||
      typeof payload.userId !== "string" ||
      typeof payload.companyId !== "string"
    ) {
      next(new Error("Invalid or expired session"));
      return;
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
      next(new Error("Invalid or expired session"));
      return;
    }

    socket.data.companyId = session.membership.companyId;
    next();
  });

  io.on("connection", (socket) => {
    const companyId = socket.data.companyId;
    if (typeof companyId === "string") {
      void socket.join(companyRoom(companyId));
    }
  });

  return io;
}

export function emitStockUpdated(
  io: SocketIOServer,
  companyId: string,
) {
  io.to(companyRoom(companyId)).emit(STOCK_UPDATED_EVENT);
}
