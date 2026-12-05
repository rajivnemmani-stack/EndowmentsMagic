import "server-only";
import type { RecipeRuns } from "@/modules/bom";
import type { FractionalQuantityCheck } from "@/modules/catalog";
import { hasFractionalStock, productionRunsByBom } from "@/modules/inventory";
import { hasFractionalProjection } from "@/modules/planning";
import { hasFractionalSale } from "@/modules/sales";

/**
 * Composition root for ports: the modules that record quantities tell the catalog whether
 * decimals were recorded (the catalog doesn't depend on them — dependency inversion).
 */
export const FRACTIONAL_CHECKS: FractionalQuantityCheck[] = [hasFractionalProjection, hasFractionalSale, hasFractionalStock];

/** Production runs per recipe version (recorded by inventory) for the recipe screens. */
export const RECIPE_RUNS: RecipeRuns = productionRunsByBom;
