// @ts-check

import { styleText } from "node:util";
import { deepFreeze } from "../deep-freeze.cjs";

/** @type {import("markdownlint-cli2").OutputFormatter} */
const formatter = (options) => {
  const { logError, logMessage } = options;
  logMessage(styleText("yellow", "yellow"), { "preserveAnsiEscapeCodes": false });
  logMessage(styleText("yellowBright", "yellowBright"), { "preserveAnsiEscapeCodes": true });
  logError(styleText("red", "red"), { "preserveAnsiEscapeCodes": false });
  logError(styleText("redBright", "redBright"), { "preserveAnsiEscapeCodes": true });
};

export default deepFreeze(formatter);
