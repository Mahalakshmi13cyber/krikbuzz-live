import { beforeAll, afterAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import bcrypt from "bcryptjs";
import { Role } from "@prisma/client";
import { createApp } from "../src/app";
import { prisma } from "../src/db";
import { seedAdmin } from "../../prisma/seed";

const app = createApp();

describe("Krikbuzz Live M1 Contract Tests", () => {
  beforeAll(async () => {
    process.env.ADMIN_EMAIL = "admin@krikbuzz.live";
    process.env.ADMIN_PASSWORD = "AdminSecret123!";
    process.env.ADMIN_NAME = "Match Admin";
    await prisma.$connect();
  });

  beforeEach(async () => {
    await prisma.user.deleteMany();
  });

  afterAll(async () => {
    await prisma.user.deleteMany();
    await prisma.$disconnect();
  });

  describe("GET /api/health", () => {
    it("returns 200 with { status: 'ok' }", async () => {
      const res = await request(app).get("/api/health");
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ status: "ok" });
    });
  });

  describe("POST /api/auth/signup", () => {
    it("creates a fan user, hashes password with bcrypt, and returns token + user", async () => {
      const res = await request(app).post("/api/auth/signup").send({
        email: "Fan@Example.com",
        password: "password123",
        name: "Virat Fan",
      });

      expect(res.status).toBe(201);
      expect(typeof res.body.token).toBe("string");
      expect(res.body.token.length).toBeGreaterThan(20);
      expect(res.body.user).toMatchObject({
        email: "fan@example.com",
        name: "Virat Fan",
        role: "fan",
      });
      expect(res.body.user.id).toBeTruthy();
      expect(res.body.user.passwordHash).toBeUndefined();

      const dbUser = await prisma.user.findUnique({
        where: { email: "fan@example.com" },
      });
      expect(dbUser).not.toBeNull();
      expect(dbUser!.role).toBe(Role.fan);
      expect(dbUser!.passwordHash).not.toBe("password123");
      expect(await bcrypt.compare("password123", dbUser!.passwordHash)).toBe(true);
    });

    it("never accepts a role from the client (ignores role: 'admin')", async () => {
      const res = await request(app).post("/api/auth/signup").send({
        email: "sneaky@example.com",
        password: "password123",
        name: "Sneaky User",
        role: "admin",
      });

      expect(res.status).toBe(201);
      expect(res.body.user.role).toBe("fan");

      const dbUser = await prisma.user.findUnique({
        where: { email: "sneaky@example.com" },
      });
      expect(dbUser!.role).toBe(Role.fan);
    });

    it("returns 409 on duplicate email", async () => {
      await request(app).post("/api/auth/signup").send({
        email: "dup@example.com",
        password: "password123",
        name: "First",
      });

      const res = await request(app).post("/api/auth/signup").send({
        email: "DUP@example.com",
        password: "password123",
        name: "Second",
      });

      expect(res.status).toBe(409);
      expect(res.body.error).toBeTruthy();
    });

    it("returns 400 on invalid input", async () => {
      const res = await request(app).post("/api/auth/signup").send({
        email: "not-an-email",
        password: "123",
        name: "",
      });

      expect(res.status).toBe(400);
      expect(res.body.error).toBeTruthy();
    });
  });

  describe("POST /api/auth/login", () => {
    it("logs in an existing user and returns token + user", async () => {
      await request(app).post("/api/auth/signup").send({
        email: "rohit@example.com",
        password: "password123",
        name: "Rohit Fan",
      });

      const res = await request(app).post("/api/auth/login").send({
        email: "rohit@example.com",
        password: "password123",
      });

      expect(res.status).toBe(200);
      expect(typeof res.body.token).toBe("string");
      expect(res.body.user).toMatchObject({
        email: "rohit@example.com",
        name: "Rohit Fan",
        role: "fan",
      });
      expect(res.body.user.passwordHash).toBeUndefined();
    });

    it("returns 401 on wrong password or unknown email", async () => {
      await request(app).post("/api/auth/signup").send({
        email: "user@example.com",
        password: "password123",
        name: "User",
      });

      const wrongPass = await request(app).post("/api/auth/login").send({
        email: "user@example.com",
        password: "wrongpassword",
      });
      expect(wrongPass.status).toBe(401);

      const unknownUser = await request(app).post("/api/auth/login").send({
        email: "nobody@example.com",
        password: "password123",
      });
      expect(unknownUser.status).toBe(401);
    });
  });

  describe("Bearer Auth & Role Middleware", () => {
    it("rejects missing or invalid Bearer token with 401", async () => {
      const noHeader = await request(app).get("/api/auth/me");
      expect(noHeader.status).toBe(401);

      const badToken = await request(app)
        .get("/api/auth/me")
        .set("Authorization", "Bearer invalid.jwt.token");
      expect(badToken.status).toBe(401);
    });

    it("allows fan to access /api/auth/me but blocks /api/admin/ping with 403", async () => {
      const signup = await request(app).post("/api/auth/signup").send({
        email: "fan2@example.com",
        password: "password123",
        name: "Fan Two",
      });
      const token = signup.body.token;

      const meRes = await request(app)
        .get("/api/auth/me")
        .set("Authorization", `Bearer ${token}`);
      expect(meRes.status).toBe(200);
      expect(meRes.body.user.role).toBe("fan");

      const adminRes = await request(app)
        .get("/api/admin/ping")
        .set("Authorization", `Bearer ${token}`);
      expect(adminRes.status).toBe(403);
    });

    it("seeds admin from env vars and allows admin to access /api/admin/ping", async () => {
      await seedAdmin();
      // Idempotent second run
      await seedAdmin();

      const login = await request(app).post("/api/auth/login").send({
        email: "admin@krikbuzz.live",
        password: "AdminSecret123!",
      });
      expect(login.status).toBe(200);
      expect(login.body.user.role).toBe("admin");

      const adminRes = await request(app)
        .get("/api/admin/ping")
        .set("Authorization", `Bearer ${login.body.token}`);
      expect(adminRes.status).toBe(200);
      expect(adminRes.body).toEqual({ ok: true, role: "admin" });
    });
  });
});
