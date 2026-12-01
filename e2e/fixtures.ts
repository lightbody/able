// What every test imports instead of @playwright/test:
//
//   import { expect, test } from "../fixtures";
//
// Each feature that changes how tests run adds one line here.
import { test as base } from "@playwright/test";
import { withSignIn } from "./support/sign-in"; // able:only auth

export { expect } from "@playwright/test";

let test = base;
// Tests tagged @signed-in start signed in as the Test User. // able:only auth
test = withSignIn(test); // able:only auth
export { test };
