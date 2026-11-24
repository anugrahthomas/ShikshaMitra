import { PrismaClient } from "@prisma/client";
import "./config.js"; // ensure dotenv is loaded before the client reads DATABASE_URL

export const prisma = new PrismaClient();

export async function disconnectDb(): Promise<void> {
  await prisma.$disconnect();
}
