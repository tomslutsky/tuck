/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as aggregates from "../aggregates.js";
import type * as auth from "../auth.js";
import type * as companionKeys from "../companionKeys.js";
import type * as crons from "../crons.js";
import type * as fxRates from "../fxRates.js";
import type * as households from "../households.js";
import type * as http from "../http.js";
import type * as ibkrFlex from "../ibkrFlex.js";
import type * as investmentSchema from "../investmentSchema.js";
import type * as investments from "../investments.js";
import type * as ledger from "../ledger.js";
import type * as myFunctions from "../myFunctions.js";
import type * as rawIngestion from "../rawIngestion.js";
import type * as rawIngestionSchema from "../rawIngestionSchema.js";
import type * as reconciliation from "../reconciliation.js";
import type * as syncPlan from "../syncPlan.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  aggregates: typeof aggregates;
  auth: typeof auth;
  companionKeys: typeof companionKeys;
  crons: typeof crons;
  fxRates: typeof fxRates;
  households: typeof households;
  http: typeof http;
  ibkrFlex: typeof ibkrFlex;
  investmentSchema: typeof investmentSchema;
  investments: typeof investments;
  ledger: typeof ledger;
  myFunctions: typeof myFunctions;
  rawIngestion: typeof rawIngestion;
  rawIngestionSchema: typeof rawIngestionSchema;
  reconciliation: typeof reconciliation;
  syncPlan: typeof syncPlan;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  auth: import("@convex-dev/auth/_generated/component.js").ComponentApi<"auth">;
  authPassword: import("@convex-dev/auth/components/password/_generated/component.js").ComponentApi<"authPassword">;
  authUsername: import("@convex-dev/auth/components/username/_generated/component.js").ComponentApi<"authUsername">;
  transactionsByHousehold: import("@convex-dev/aggregate/_generated/component.js").ComponentApi<"transactionsByHousehold">;
};
