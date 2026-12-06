/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as account from "../account.js";
import type * as admin from "../admin.js";
import type * as aiMealDraft from "../aiMealDraft.js";
import type * as catalog from "../catalog.js";
import type * as cooking from "../cooking.js";
import type * as energy from "../energy.js";
import type * as hints from "../hints.js";
import type * as history from "../history.js";
import type * as households from "../households.js";
import type * as http from "../http.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_dayNutrition from "../lib/dayNutrition.js";
import type * as lib_energy from "../lib/energy.js";
import type * as lib_hints from "../lib/hints.js";
import type * as lib_macros from "../lib/macros.js";
import type * as lib_personPrivacy from "../lib/personPrivacy.js";
import type * as lib_privacy from "../lib/privacy.js";
import type * as lib_validation from "../lib/validation.js";
import type * as mcp from "../mcp.js";
import type * as mcpContext from "../mcpContext.js";
import type * as mcpFoodReuse from "../mcpFoodReuse.js";
import type * as mcpGoals from "../mcpGoals.js";
import type * as mcpMacros from "../mcpMacros.js";
import type * as mcpMealCard from "../mcpMealCard.js";
import type * as mcpMealCorrections from "../mcpMealCorrections.js";
import type * as mcpOperations from "../mcpOperations.js";
import type * as mcpPreferences from "../mcpPreferences.js";
import type * as mcpValidators from "../mcpValidators.js";
import type * as mcpWeight from "../mcpWeight.js";
import type * as meals from "../meals.js";
import type * as migrations from "../migrations.js";
import type * as nutrition from "../nutrition.js";
import type * as people from "../people.js";
import type * as privacy from "../privacy.js";
import type * as recipes from "../recipes.js";
import type * as savedFoods from "../savedFoods.js";
import type * as seed from "../seed.js";
import type * as userPreferences from "../userPreferences.js";
import type * as validators from "../validators.js";
import type * as weight from "../weight.js";
import type * as widgets from "../widgets.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  account: typeof account;
  admin: typeof admin;
  aiMealDraft: typeof aiMealDraft;
  catalog: typeof catalog;
  cooking: typeof cooking;
  energy: typeof energy;
  hints: typeof hints;
  history: typeof history;
  households: typeof households;
  http: typeof http;
  "lib/auth": typeof lib_auth;
  "lib/dayNutrition": typeof lib_dayNutrition;
  "lib/energy": typeof lib_energy;
  "lib/hints": typeof lib_hints;
  "lib/macros": typeof lib_macros;
  "lib/personPrivacy": typeof lib_personPrivacy;
  "lib/privacy": typeof lib_privacy;
  "lib/validation": typeof lib_validation;
  mcp: typeof mcp;
  mcpContext: typeof mcpContext;
  mcpFoodReuse: typeof mcpFoodReuse;
  mcpGoals: typeof mcpGoals;
  mcpMacros: typeof mcpMacros;
  mcpMealCard: typeof mcpMealCard;
  mcpMealCorrections: typeof mcpMealCorrections;
  mcpOperations: typeof mcpOperations;
  mcpPreferences: typeof mcpPreferences;
  mcpValidators: typeof mcpValidators;
  mcpWeight: typeof mcpWeight;
  meals: typeof meals;
  migrations: typeof migrations;
  nutrition: typeof nutrition;
  people: typeof people;
  privacy: typeof privacy;
  recipes: typeof recipes;
  savedFoods: typeof savedFoods;
  seed: typeof seed;
  userPreferences: typeof userPreferences;
  validators: typeof validators;
  weight: typeof weight;
  widgets: typeof widgets;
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
  mcp: import("@convex-dev/mcp/_generated/component.js").ComponentApi<"mcp">;
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
