import type { Dictionary } from "../core";
import { accounts } from "./accounts";
import { admin } from "./admin";
import { approvals } from "./approvals";
import { common } from "./common";
import { dashboard } from "./dashboard";
import { masters } from "./masters";
import { payments } from "./payments";
import { purchases } from "./purchases";
import { reports } from "./reports";
import { sales } from "./sales";
import { stock } from "./stock";
import { billing } from "./billing";
import { messages } from "./messages";
import { platform } from "./platform";

export const TE_AREAS = { common, dashboard, sales, stock, masters, purchases, accounts, reports, admin, payments, approvals, billing, messages, platform };
export const te: Dictionary = Object.assign({}, ...Object.values(TE_AREAS));
