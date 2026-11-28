import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const page = readFileSync("src/pages/todo.astro", "utf8");
const component = readFileSync("src/components/focus-flow/FocusFlowWeb.tsx", "utf8");
const navigation = readFileSync("src/consts.ts", "utf8");

test("todo web app is reachable from the site navigation", () => {
  assert.match(page, /<FocusFlowWeb client:load/);
  assert.match(navigation, /text: "待办", href: "\/todo"/);
});

test("todo web app stores its data locally without desktop IPC", () => {
  assert.match(component, /localStorage\.setItem/);
  assert.match(component, /nimo-focusflow-web-v1/);
  assert.doesNotMatch(component, /window\.electron|ipc\./);
});
