#!/usr/bin/env node

// @ts-check

import { format, stripVTControlCharacters } from "node:util";
import { main as markdownlintCli2 } from "./markdownlint-cli2.mjs";

/** @type {import("./markdownlint-cli2.mjs").Logger} */
const logMessage = (message, options) => console.log(options?.preserveAnsiEscapeCodes ? message : stripVTControlCharacters(message));
/** @type {import("./markdownlint-cli2.mjs").Logger} */
const logError = (message, options) => console.error(options?.preserveAnsiEscapeCodes ? message : stripVTControlCharacters(message));

const params = {
  "argv": process.argv.slice(2),
  logMessage,
  logError,
  "allowStdin": true
};
try {
  process.exitCode = await markdownlintCli2(params);
} catch (error) {
  logError(format("%O", error));
  process.exitCode = 2;
}
