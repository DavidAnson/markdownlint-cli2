// @ts-check

import nodeFs from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import Ajv from "ajv";
import * as globby from "globby";
// eslint-disable-next-line @stylistic/quote-props
import packageJson from "../package.json" with { type: "json" };
import { readConfig } from "markdownlint/promise";
import { main as markdownlintCli2 } from "../markdownlint-cli2.mjs";
import parsers from "../parsers/parsers.mjs";
import jsoncParse from "../parsers/jsonc-parse.mjs";
import tomlParse from "../parsers/toml-parse.mjs";
import yamlParse from "../parsers/yaml-parse.mjs";
import FsVirtual from "../webworker/fs-virtual.cjs";
import firstLine from "./customRules/rules/first-line.cjs";

const schemaIdVersionRe = /^.*v(?<version>\d+\.\d+\.\d+).*$/u;
// eslint-disable-next-line @stylistic/quote-props
import markdownlintConfigSchemaDefinition from "../schema/markdownlint-config-schema.json" with { type: "json" };
// eslint-disable-next-line @stylistic/quote-props
import markdownlintCli2ConfigSchemaDefinition from "../schema/markdownlint-cli2-config-schema.json" with { type: "json" };

const outputFormatterLengthIs = (/** @type {import("node:test").TestContext} */ t, /** @type {number} */ length) => (/** @type {import("../markdownlint-cli2.mjs").OutputFormatterOptions} */ options) => {
  const { results } = options;
  t.assert.equal(Object.keys(results).length, length, JSON.stringify(results, null, 2));
};

test.suite(import.meta.url.replace(/^.*?\/(?<name>[^/]*)$/u, "$<name>"), () => {

  test("name and version", (t) => {
    t.plan(3);
    const logMessage = (/** @type {string} */ msg) => {
      const match = (/^(?<name>\S+)\sv(?<version>\S+)\s/u).exec(msg);
      // eslint-disable-next-line unicorn/prefer-early-return
      if (match) {
        // @ts-ignore
        const { name, version } = match.groups;
        t.assert.equal(name, packageJson.name);
        t.assert.equal(version, packageJson.version);
      }
    };
    const logError = (/** @type {string} */ msg) => t.assert.fail(`message logged: ${msg}`);
    return markdownlintCli2({
      "argv": [],
      logMessage,
      logError
    }).
      then((exitCode) => t.assert.equal(exitCode, 2));
  });

  test("version numbers match", async (t) => {
    t.plan(145);
    const files = [
      // See previous test
      // "./package.json",
      "./.pre-commit-hooks.yaml",
      "./CHANGELOG.md",
      "./README.md",
      "./doc/OutputFormatters.md",
      "./schema/markdownlint-cli2-config-schema.json",
      "./schema/markdownlint-config-schema.json"
    ];
    /** @type { [ string, RegExp ][] } */
    const packages = [
      // eslint-disable-next-line prefer-named-capture-group
      [ packageJson.version, /(?:DavidAnson\/markdownlint-cli2\/|markdownlint-cli2\/blob\/|davidanson\/markdownlint-cli2(?:-rules)?:|rev: )v(\d+\.\d+\.\d+)/gu ],
      // eslint-disable-next-line prefer-named-capture-group
      [ packageJson.dependencies.markdownlint, /(?:DavidAnson\/markdownlint|markdownlint\/blob)\/v(\d+\.\d+\.\d+)/gu ]
    ];
    const contents = await Promise.all(files.map((file) => fs.readFile(file, "utf8")));
    for (const content of contents) {
      // eslint-disable-next-line init-declarations
      let match;
      for (const [ version, githubProjectOrFileRe ] of packages) {
        while ((match = githubProjectOrFileRe.exec(content)) !== null) {
          t.assert.equal(match[1], version);
        }
      }
      // eslint-disable-next-line prefer-named-capture-group
      const firstChangelogRe = /## (\d+\.\d+\.\d+)/u;
      match = firstChangelogRe.exec(content);
      if (match) {
        t.assert.equal(match[1], packageJson.version);
      }
    }
  });

  test("README files", (t) => {
    t.plan(1);
    const uncalled = (/** @type {string} */ msg) => t.assert.fail(`message logged: ${msg}`);
    const argv = [
      "CHANGELOG.md",
      "README.md",
      "./doc/OutputFormatters.md",
      "./formatter-default/README.md",
      "./formatter-codequality/README.md",
      "./formatter-json/README.md",
      "./formatter-junit/README.md",
      "./formatter-pretty/README.md",
      "./formatter-sarif/README.md",
      "./formatter-summarize/README.md",
      "./formatter-template/README.md",
      "./schema/ValidatingConfiguration.md"
    ];
    return markdownlintCli2({
      argv,
      "logError": uncalled
    }).
      then((exitCode) => t.assert.equal(exitCode, 0));
  });

  test("validateMarkdownlintConfigSchema", async (t) => {
    t.plan(45);

    // Validate schema
    const ajv = new Ajv({
      "allowUnionTypes": true
    });
    const validateConfigSchema = ajv.compile(markdownlintConfigSchemaDefinition);
    t.assert.equal(
      markdownlintConfigSchemaDefinition.$id.replace(schemaIdVersionRe, "$<version>"),
      packageJson.dependencies.markdownlint
    );
    t.assert.equal(
      markdownlintConfigSchemaDefinition.$id,
      markdownlintConfigSchemaDefinition.properties.$schema.default
    );

    // Validate instances
    const files = await globby.globby(
      [
        "**/*.markdownlint.(json|jsonc|yaml|yml)",
        "!node_modules/**",
        "!**/*-copy-*/**",
        "!**/*invalid/**",
        "!**/*mismatch/**",
        "!**/*null/**",
        "!**/*number/**",
        "!**/invalid.*"
      ],
      {
        "dot": true
      }
    );
    await Promise.all(files.map(async (file) => {
      const content = await fs.readFile(file, "utf8");
      const data = /ya?ml$/iu.test(file) ? yamlParse(content) : jsoncParse(content);
      const instanceResult = validateConfigSchema(data);
      t.assert.equal(
        instanceResult,
        true,
        `${file}\n${JSON.stringify(validateConfigSchema.errors, null, 2)}`
      );
    }));
  });

  test("validateMarkdownlintCli2ConfigSchema", async (t) => {
    t.plan(125);

    // Validate schema
    const ajv = new Ajv({
      "allowUnionTypes": true,
      "strictTuples": false
    });
    ajv.addSchema(markdownlintConfigSchemaDefinition);
    const validateConfigSchema = ajv.compile(markdownlintCli2ConfigSchemaDefinition);
    t.assert.equal(
      markdownlintCli2ConfigSchemaDefinition.$id.replace(schemaIdVersionRe, "$<version>"),
      packageJson.version
    );
    t.assert.equal(
      markdownlintCli2ConfigSchemaDefinition.$id,
      markdownlintCli2ConfigSchemaDefinition.properties.$schema.default
    );

    // Validate instances
    const files = await globby.globby(
      [
        "**/*.markdownlint-cli2.(json|jsonc|yaml|yml)",
        "!node_modules/**",
        "!**/*-copy-*/**",
        "!**/*invalid/**",
        "!**/*mismatch/**",
        "!**/*null/**",
        "!**/*number/**",
        "!**/invalid.*",
        "!test/customRules/dir/subdir2/.markdownlint-cli2.jsonc",
        "!test/overrides-scenarios/empty-overrides/**",
        "!test/overrides-scenarios/no-(combine|config|filter)/**"
      ],
      {
        "dot": true
      }
    );
    await Promise.all(files.map(async (file) => {
      const content = await fs.readFile(file, "utf8");
      const data = /ya?ml$/iu.test(file) ? yamlParse(content) : jsoncParse(content);
      const instanceResult = validateConfigSchema(data);
      t.assert.equal(
        instanceResult,
        true,
        `${file}\n${JSON.stringify(validateConfigSchema.errors, null, 2)}`
      );
    }));
  });

  test("validateExampleObjectsMatch", async (t) => {
    t.plan(2);
    const jsonExample = jsoncParse(
      await fs.readFile(
        "./test/markdownlint-cli2-jsonc-example/.markdownlint-cli2.jsonc",
        "utf8"
      )
    );
    const yamlExample = yamlParse(
      await fs.readFile(
        "./test/markdownlint-cli2-yaml-example/.markdownlint-cli2.yaml",
        "utf8"
      )
    );
    t.assert.deepEqual(yamlExample, jsonExample);
    const tomlExample = tomlParse(
      await fs.readFile(
        "./test/markdownlint-cli2-toml-example/.markdownlint-cli2.toml",
        "utf8"
      )
    );
    t.assert.deepEqual(tomlExample, jsonExample);
  });

  test("parser precedence", async (t) => {
    t.plan(4);
    /** @type { [ string, string ][] } */
    const files = [
      [ "/json", "{ \"value\": true }" ],
      [ "/toml", "value = true" ],
      [ "/yaml", "value: true" ]
    ];
    t.assert.equal(files.length, parsers.length);
    const fsv = new FsVirtual(files);
    await Promise.all(files.map(async ([ name ]) => {
      // @ts-ignore
      const config = await readConfig(name, parsers, fsv);
      t.assert.deepEqual(config, { "value": true });
    }));
  });

  test("absolute path to directory glob", async (t) => {
    t.plan(1);
    const argv = [ path.resolve("./test/no-config") ];
    const exitCode = await markdownlintCli2({ argv });
    t.assert.equal(exitCode, 1);
  });

  test("main options default", (t) => {
    t.plan(2);
    const uncalled = (/** @type {string} */ msg) => t.assert.fail(`message logged: ${msg}`);
    return Promise.all([
      markdownlintCli2({
        "directory": "test/main-options-default",
        "argv": [ "*.md" ],
        "logError": uncalled,
        "optionsDefault": {
          "config": {
            "single-trailing-newline": false
          },
          "ignores": [ "viewme.md" ]
        }
      }),
      markdownlintCli2({
        "directory": "test/main-options-default",
        "argv": [ "info.md" ],
        "optionsDefault": {
          "customRules": [ firstLine ]
        }
      })
    ]).
      then((exitCodes) => {
        const [ exitCode0, exitCode1 ] = exitCodes;
        t.assert.equal(exitCode0, 0);
        t.assert.equal(exitCode1, 1);
      });
  });

  test("main options override", (t) => {
    t.plan(2);
    const uncalled = (/** @type {string} */ msg) => t.assert.fail(`message logged: ${msg}`);
    return markdownlintCli2({
      "directory": "test/main-options-override",
      "argv": [ "*.md" ],
      "logError": uncalled,
      "optionsOverride": {
        "config": {
          "no-trailing-spaces": false
        },
        "fix": false,
        "outputFormatters": [ [ outputFormatterLengthIs(t, 2) ] ]
      }
    }).
      then((exitCode) => t.assert.equal(exitCode, 1));
  });

  test("alternate file contents", (t) => {
    t.plan(2);
    const argv = [
      "README.md",
      "./doc/OutputFormatters.md",
      "./formatter-default/README.md",
      "./formatter-codequality/README.md",
      "./formatter-json/README.md",
      "./formatter-junit/README.md",
      "./formatter-pretty/README.md",
      "./formatter-sarif/README.md",
      "./formatter-summarize/README.md",
      "./formatter-template/README.md",
      "./test/all-ok/viewme.md",
      "./test/no-config/viewme.md",
      "./test/markdownlint-json/viewme.md",
      "./test/markdownlint-yaml/viewme.md"
    ];
    const fileContents = {
      "README.md": "# Heading",
      "./doc/OutputFormatters.md": "# Heading\n\n\tText.\n\n",
      "./test/all-ok/viewme.md": "# Heading",
      "./test/no-config/viewme.md": "# Heading\n",
      "./test/markdownlint-json/viewme.md": "# Heading",
      "./test/markdownlint-yaml/viewme.md": "# Heading\n"
    };
    const nonFileContents = {
      "untitled-1": "# Heading",
      "untitled-2": "# Heading\n",
      "untitled-3": ""
    };
    return markdownlintCli2({
      argv,
      fileContents,
      nonFileContents,
      "optionsOverride": {
        "outputFormatters": [ [ outputFormatterLengthIs(t, 7) ] ]
      }
    }).
      then((exitCode) => t.assert.equal(exitCode, 1));
  });

  test("alternate file contents with ignores", (t) => {
    t.plan(2);
    const argv = [
      "./test/markdownlint-cli2-jsonc-example/viewme.md",
      "./test/markdownlint-cli2-yaml-example/viewme.md"
    ];
    const fileContents = {
      "./test/markdownlint-cli2-jsonc-example/viewme.md": "# Heading"
    };
    return markdownlintCli2({
      argv,
      fileContents,
      "optionsOverride": {
        "fix": false,
        "outputFormatters": [ [ outputFormatterLengthIs(t, 4) ] ]
      }
    }).
      then((exitCode) => t.assert.equal(exitCode, 1));
  });

  test("extension scenario, file, no changes", (t) => {
    t.plan(2);
    return markdownlintCli2({
      "directory": import.meta.dirname,
      "argv": [ ":./markdownlint-json/viewme.md" ],
      "optionsOverride": {
        "outputFormatters": [ [ outputFormatterLengthIs(t, 4) ] ]
      }
    }).
      then((exitCode) => t.assert.equal(exitCode, 1));
  });

  test("extension scenario, file, changes", (t) => {
    t.plan(2);
    return markdownlintCli2({
      "directory": import.meta.dirname,
      "argv": [ ":./markdownlint-json/viewme.md" ],
      "fileContents": {
        "./markdownlint-json/viewme.md": "# Title\n\n> Tagline \n\n\n"
      },
      "optionsOverride": {
        "outputFormatters": [ [ outputFormatterLengthIs(t, 1) ] ]
      }
    }).
      then((exitCode) => t.assert.equal(exitCode, 1));
  });

  test("extension scenario, no file", (t) => {
    t.plan(2);
    return markdownlintCli2({
      "directory": import.meta.dirname,
      "argv": [],
      "nonFileContents": {
        "untitled-1": "# Title\n\nText\t\n"
      },
      "optionsOverride": {
        "outputFormatters": [ [ outputFormatterLengthIs(t, 2) ] ]
      }
    }).
      then((exitCode) => t.assert.equal(exitCode, 1));
  });

  test("extension scenario, no file, empty", (t) => {
    t.plan(2);
    return markdownlintCli2({
      "directory": import.meta.dirname,
      "argv": [],
      "nonFileContents": {
        "untitled-1": ""
      },
      "optionsOverride": {
        "outputFormatters": [ [ outputFormatterLengthIs(t, 0) ] ]
      }
    }).
      then((exitCode) => t.assert.equal(exitCode, 0));
  });

  test("extension scenario, ignores handled", (t) => {
    t.plan(2);
    const fileContents = {
      "viewme.md": "Heading",
      "ignoreme.md": "Heading\n",
      "dir/viewme.md": "Heading",
      "dir/ignoreme.md": "Heading\n",
      "dir/subdir/viewme.md": "Heading",
      "dir/subdir/ignoreme.md": "Heading\n"
    };
    const argv = Object.keys(fileContents).map((key) => `:${key}`);
    return markdownlintCli2({
      "directory": path.join(import.meta.dirname, "extension-scenario-ignores"),
      argv,
      fileContents,
      "optionsOverride": {
        "outputFormatters": [ [ outputFormatterLengthIs(t, 6) ] ]
      }
    }).
      then((exitCode) => t.assert.equal(exitCode, 1));
  });

  test("extension scenario, ignores handled, absolute paths", (t) => {
    t.plan(2);
    const directory = path.join(import.meta.dirname, "extension-scenario-ignores");
    const fileContents = Object.fromEntries(
      Object.entries({
        "viewme.md": "Heading",
        "ignoreme.md": "Heading\n",
        "dir/viewme.md": "Heading",
        "dir/ignoreme.md": "Heading\n",
        "dir/subdir/viewme.md": "Heading",
        "dir/subdir/ignoreme.md": "Heading\n"
      }).map((entry) => [
        path.resolve(directory, entry[0]),
        entry[1]
      ])
    );
    const argv = Object.keys(fileContents).map((key) => `:${key}`);
    return markdownlintCli2({
      directory,
      argv,
      fileContents,
      "optionsOverride": {
        "outputFormatters": [ [ outputFormatterLengthIs(t, 6) ] ]
      }
    }).
      then((exitCode) => t.assert.equal(exitCode, 1));
  });

  test("extension scenario, globs ignored/filtered", (t) => {
    t.plan(2);
    return markdownlintCli2({
      "directory": path.join(import.meta.dirname, "extension-scenario-globs"),
      "argv": [
        ":viewme.md",
        ":dir/viewme.md",
        ":dir/subdir/viewme.md",
        ":dir2/viewme.md"
      ],
      "fileContents": {
        "viewme.md": "Heading",
        "dir/viewme.md": "Heading",
        "dir/subdir/viewme.md": "Heading",
        "dir2/viewme.md": "Heading"
      },
      "noGlobs": true,
      "optionsOverride": {
        "outputFormatters": [ [ outputFormatterLengthIs(t, 4) ] ]
      }
    }).
      then((exitCode) => t.assert.equal(exitCode, 1));
  });

  test("backslash translation", (t) => {
    t.plan(2);
    return markdownlintCli2({
      "directory": import.meta.dirname,
      "argv": [
        "./markdownlint-json/viewme.md",
        "markdownlint-jsonc/viewme.md",
        path.join(import.meta.dirname, "markdownlint-cli2-jsonc/viewme.md"),
        ".\\markdownlint-yml\\viewme.md",
        "markdownlint-yaml\\viewme.md",
        path.join(import.meta.dirname, "markdownlint-cli2-yaml\\viewme.md")
      ],
      "optionsOverride": {
        "outputFormatters": [ [ outputFormatterLengthIs(t, 24) ] ]
      }
    }).
      then((exitCode) => t.assert.equal(exitCode, 1));
  });

  test("custom fs, extension scenario for untitled", (t) => {
    t.plan(4);
    let accessCalls = 0;
    const access = (/** @type {string} */ file) => {
      accessCalls++;
      return (path.basename(file) === ".markdownlint-cli2.jsonc")
        ? Promise.resolve()
        : Promise.reject(new Error("No access"));
    };
    const readFile = (/** @type {string} */ file) => {
      t.assert.equal(path.basename(file), ".markdownlint-cli2.jsonc");
      return Promise.resolve(JSON.stringify({
        "config": {
          "first-line-heading": false
        }
      }));
    };
    const writeFile = () => {
      t.assert.fail("writeFile called");
    };
    return markdownlintCli2({
      "nonFileContents": {
        "name": "Text"
      },
      "optionsOverride": {
        "outputFormatters": [ [ outputFormatterLengthIs(t, 1) ] ]
      },
      "fs": {
        "promises": {
          access,
          readFile,
          writeFile
        }
      },
      "noModules": true
    }).
      then((exitCode) => {
        t.assert.equal(exitCode, 1);
        t.assert.equal(accessCalls, 6);
      });
  });

  test("custom fs, extension scenario with exception", (t) => {
    t.plan(1);
    return markdownlintCli2({
      "argv": [ "unused" ],
      "fs": {
        "promises": {
          "access": () => Promise.reject(new Error("No access")),
          "stat": () => Promise.reject(new Error("No stat"))
        },
        "access": null,
        "lstat": null,
        "stat": null,
        "readdir": null,
        "readFile": null
      }
    }).
      then((exitCode) => {
        t.assert.equal(exitCode, 0);
      });
  });

  test("custom fs, file and path including/escaping ':'", (t) => {
    t.plan(2);
    const names = [
      "normal.md",
      ":literal.md",
      "\\:escaped.md",
      "path/normal.md",
      ":path/literal.md",
      "\\:path/escaped.md"
    ];
    /** @type {[string, string][]} */
    const files = names.map((name) =>
      // eslint-disable-next-line @stylistic/list-style
      [ `/dir/${name.replace(/^:/u, "").replace(/^\\:/u, ":")}`, "# Heading" ]
    );
    return markdownlintCli2({
      "directory": "/dir",
      "argv": names,
      "optionsOverride": {
        "outputFormatters": [ [ outputFormatterLengthIs(t, 6) ] ]
      },
      "fs": new FsVirtual(files)
    }).
      then((exitCode) => {
        t.assert.equal(exitCode, 1);
      });
  });

  test("custom fs, using node:fs", (t) => {
    t.plan(2);
    return markdownlintCli2({
      "directory": "test/markdownlint-cli2-jsonc",
      "argv": [ "**/*.md" ],
      "optionsOverride": {
        "outputFormatters": [ [ outputFormatterLengthIs(t, 10) ] ]
      },
      "fs": nodeFs
    }).
      then((exitCode) => {
        t.assert.equal(exitCode, 1);
      });
  });

  test("custom fs, using node:fs and noModules=false", (t) => {
    t.plan(2);
    return markdownlintCli2({
      "directory": "test/markdownlint-cjs",
      "argv": [ "**/*.md" ],
      "optionsOverride": {
        "outputFormatters": [ [ outputFormatterLengthIs(t, 11) ] ]
      },
      "fs": nodeFs,
      "noModules": false
    }).
      then((exitCode) => {
        t.assert.equal(exitCode, 1);
      });
  });

  test("custom fs, using node:fs and noModules=true", (t) => {
    t.plan(2);
    return markdownlintCli2({
      "directory": "test/markdownlint-cjs",
      "argv": [ "**/*.md" ],
      "optionsOverride": {
        "outputFormatters": [ [ outputFormatterLengthIs(t, 14) ] ]
      },
      "fs": nodeFs,
      "noModules": true
    }).
      then((exitCode) => {
        t.assert.equal(exitCode, 1);
      });
  });

  test("custom fs, using FsVirtual", async (t) => {
    t.plan(2);
    const baseDir = "/virtual";
    const directory = path.join(import.meta.dirname, "markdownlint-cli2-jsonc");
    const files = await FsVirtual.mirrorDirectory(nodeFs, directory, globby, baseDir);
    const exitCode = await markdownlintCli2({
      "directory": baseDir,
      "argv": [ "**/*.md", "viewme.md" ],
      "optionsOverride": {
        "outputFormatters": [ [ outputFormatterLengthIs(t, 10) ] ]
      },
      "fs": new FsVirtual(files),
      "noModules": true
    });
    t.assert.equal(exitCode, 1);
  });

  test("--help", (t) => {
    t.plan(2);
    /** @type {string[]} */
    const stdouts = [];
    return markdownlintCli2({
      "argv": [ "--help" ],
      "logMessage": (/** @type {string} */ msg) => {
        stdouts.push(msg);
      },
      "logError": (/** @type {string} */ msg) => {
        t.assert.fail(`message logged: ${msg}`);
      }
    }).
      then((exitCode) => {
        t.assert.equal(exitCode, 2);
        t.assert.match(stdouts[0], /^markdownlint-cli2 v/u);
      });
  });

  test("--help, glob also present", (t) => {
    t.plan(2);
    /** @type {string[]} */
    const stdouts = [];
    return markdownlintCli2({
      "argv": [ "README.md", "--help" ],
      "logMessage": (/** @type {string} */ msg) => {
        stdouts.push(msg);
      },
      "logError": (/** @type {string} */ msg) => {
        t.assert.fail(`message logged: ${msg}`);
      }
    }).
      then((exitCode) => {
        t.assert.equal(exitCode, 2);
        t.assert.match(stdouts[0], /^markdownlint-cli2 v/u);
      });
  });

  test("-- stops matching parameters per POSIX Utility Conventions 12.2 Guideline 10", async (t) => {
    t.plan(17);
    /** @type {[string, string][]} */
    const files = [
      [ "/--fix", "# Title" ],
      [ "/bad.md", "# Title" ],
      [ "/good.md", "# Title\n" ]
    ];
    const scenario = async (/** @type {string[]} */ argv, /** @type {number} */ exitCode) => t.assert.equal(
      await markdownlintCli2({
        argv,
        "directory": "/",
        "fs": new FsVirtual(files)
      }),
      exitCode
    );
    await scenario([], 2);
    await scenario([ "--" ], 2);
    await scenario([ "--fix" ], 2);
    await scenario([ "--fix", "--" ], 2);
    await scenario([ "--", "--fix" ], 1);
    await scenario([ "bad.md" ], 1);
    await scenario([ "bad.md", "--" ], 1);
    await scenario([ "--", "bad.md" ], 1);
    await scenario([ "good.md" ], 0);
    await scenario([ "good.md", "--" ], 0);
    await scenario([ "--", "good.md" ], 0);
    await scenario([ "--fix", "--", "good.md" ], 0);
    await scenario([ "--fix", "--", "bad.md" ], 0);
    await scenario([ "good.md", "--", "--fix" ], 1);
    await scenario([ "bad.md", "--", "--fix" ], 1);
    await scenario([ "--", "--" ], 0);
    files.push([ "/--", "# Title" ]);
    await scenario([ "--", "--" ], 1);
  });

  test ("- not supported by main entry point", (t) => {
    t.plan(2);
    return markdownlintCli2({
      "argv": [ "-" ],
      "optionsOverride": {
        "outputFormatters": [ [ outputFormatterLengthIs(t, 0) ] ]
      }
    }).
      then((exitCode) => {
        t.assert.equal(exitCode, 0);
      });
  });

});
