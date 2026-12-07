import { describe, expect, it } from "vitest";
import {
  can,
  canAccessFranchisee,
  canAccessFranchisor,
  canInvite,
  franchiseeScope,
  franchisorScope,
  validateUserShape,
  type SessionUser,
} from "./permissions";

const admin: SessionUser = { id: "a", role: "BROKERAGE_ADMIN", franchisorId: null, franchiseeId: null };
const alphaFranchisor: SessionUser = { id: "f", role: "FRANCHISOR", franchisorId: "alpha", franchiseeId: null };
const alphaUnit101: SessionUser = { id: "e", role: "FRANCHISEE", franchisorId: "alpha", franchiseeId: "u101" };

describe("capabilities", () => {
  it("only franchisees upload certificates", () => {
    expect(can(alphaUnit101, "certificate.upload")).toBe(true);
    expect(can(alphaFranchisor, "certificate.upload")).toBe(false);
    expect(can(admin, "certificate.upload")).toBe(false);
  });

  it("only franchisors review certificates and decide deficiencies", () => {
    for (const cap of ["certificate.review", "deficiency.decide"] as const) {
      expect(can(alphaFranchisor, cap)).toBe(true);
      expect(can(admin, cap)).toBe(false);
      expect(can(alphaUnit101, cap)).toBe(false);
    }
  });

  it("only franchisors edit requirements", () => {
    expect(can(alphaFranchisor, "requirements.edit")).toBe(true);
    expect(can(admin, "requirements.edit")).toBe(false);
  });
});

describe("tenant access", () => {
  it("franchisor sees only its own franchisor", () => {
    expect(canAccessFranchisor(alphaFranchisor, "alpha")).toBe(true);
    expect(canAccessFranchisor(alphaFranchisor, "beta")).toBe(false);
    expect(canAccessFranchisor(admin, "beta")).toBe(true);
  });

  it("franchisee sees only itself", () => {
    expect(canAccessFranchisee(alphaUnit101, { id: "u101", franchisorId: "alpha" })).toBe(true);
    expect(canAccessFranchisee(alphaUnit101, { id: "u102", franchisorId: "alpha" })).toBe(false);
    expect(canAccessFranchisee(alphaFranchisor, { id: "u102", franchisorId: "alpha" })).toBe(true);
    expect(canAccessFranchisee(alphaFranchisor, { id: "b7", franchisorId: "beta" })).toBe(false);
  });

  it("query filters match the role", () => {
    expect(franchiseeScope(admin)).toEqual({});
    expect(franchiseeScope(alphaFranchisor)).toEqual({ franchisorId: "alpha" });
    expect(franchiseeScope(alphaUnit101)).toEqual({ franchisorId: "alpha", id: "u101" });
    expect(franchisorScope(alphaUnit101)).toEqual({ franchisorId: "alpha" });
  });

  it("refuses to build a filter for a user missing its tenant", () => {
    expect(() => franchiseeScope({ ...alphaFranchisor, franchisorId: null })).toThrow();
  });
});

describe("invites", () => {
  const franchisorUser = { role: "FRANCHISOR" as const, franchisorId: "alpha", franchiseeId: null };
  const franchiseeUser = { role: "FRANCHISEE" as const, franchisorId: "alpha", franchiseeId: "u102" };
  const adminUser = { role: "BROKERAGE_ADMIN" as const, franchisorId: null, franchiseeId: null };

  it("brokerage admin can invite any valid user", () => {
    expect(canInvite(admin, adminUser)).toBe(true);
    expect(canInvite(admin, franchisorUser)).toBe(true);
    expect(canInvite(admin, { ...franchiseeUser, franchisorId: "beta", franchiseeId: "b7" })).toBe(true);
  });

  it("franchisor can invite within its own franchise only", () => {
    expect(canInvite(alphaFranchisor, franchisorUser)).toBe(true);
    expect(canInvite(alphaFranchisor, franchiseeUser)).toBe(true);
    expect(canInvite(alphaFranchisor, { ...franchisorUser, franchisorId: "beta" })).toBe(false);
    expect(canInvite(alphaFranchisor, { ...franchiseeUser, franchisorId: "beta" })).toBe(false);
    expect(canInvite(alphaFranchisor, adminUser)).toBe(false);
  });

  it("franchisees cannot invite", () => {
    expect(canInvite(alphaUnit101, franchiseeUser)).toBe(false);
  });

  it("rejects badly shaped invites", () => {
    expect(canInvite(admin, { role: "FRANCHISEE", franchisorId: "alpha", franchiseeId: null })).toBe(false);
  });
});

describe("user records", () => {
  it("enforces the tenant links each role needs", () => {
    expect(validateUserShape(admin)).toBeNull();
    expect(validateUserShape({ ...admin, franchisorId: "alpha" })).not.toBeNull();
    expect(validateUserShape({ ...alphaFranchisor, franchisorId: null })).not.toBeNull();
    expect(validateUserShape({ ...alphaUnit101, franchiseeId: null })).not.toBeNull();
  });
});
