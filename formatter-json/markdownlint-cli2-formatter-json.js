// @ts-check

"use strict";

const path = require("node:path");

/** @typedef {import("../markdownlint-cli2.mjs").OutputFormatterOptions} OutputFormatterOptions */

/**
 * @typedef {object} Parameters
 * @property {string} [name] Output file name.
 * @property {number} [spaces] Number of spaces to indent.
 */

// Writes markdownlint-cli2 results to a file in JSON format
const outputFormatter = (/** @type {OutputFormatterOptions} */ options, /** @type {Parameters} */ params = {}) => {
  const { directory, fsPromises, results } = options;
  // eslint-disable-next-line unicorn/prefer-default-parameters
  const { name, spaces } = params;
  const content = JSON.stringify(results, null, spaces || 2);
  return fsPromises.writeFile(
    path.resolve(
      directory,
      name || "markdownlint-cli2-results.json"
    ),
    content,
    "utf8"
  );
};

module.exports = outputFormatter;
